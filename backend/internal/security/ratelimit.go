package security

import (
	"fmt"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

// ClientIP extracts the remote IP without trusting spoofable X-Forwarded-For headers
// unless SYSDECK_TRUST_PROXY=true is explicitly configured.
func ClientIP(r *http.Request) string {
	if os.Getenv("SYSDECK_TRUST_PROXY") == "true" {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			if first, _, _ := strings.Cut(xff, ","); strings.TrimSpace(first) != "" {
				return strings.TrimSpace(first)
			}
		}
		if xrip := strings.TrimSpace(r.Header.Get("X-Real-IP")); xrip != "" {
			return xrip
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

type bucket struct {
	tokens     float64
	lastRefill time.Time
}

const maxRateBuckets = 10000

// RateLimiter provides per-IP token-bucket DDoS/flood protection.
type RateLimiter struct {
	mu      sync.Mutex
	buckets map[string]*bucket
	rate    float64
	burst   float64
	stopCh  chan struct{}
	once    sync.Once
}

// NewRateLimiter creates a per-IP token bucket limiter (rate req/sec, burst capacity).
func NewRateLimiter(rate, burst float64) *RateLimiter {
	rl := &RateLimiter{
		buckets: make(map[string]*bucket),
		rate:    rate,
		burst:   burst,
		stopCh:  make(chan struct{}),
	}
	go rl.cleanupLoop()
	return rl
}

// Close stops the rate limiter cleanup goroutine.
func (rl *RateLimiter) Close() {
	if rl == nil || rl.stopCh == nil {
		return
	}
	rl.once.Do(func() { close(rl.stopCh) })
}

func (rl *RateLimiter) allow(ip string) bool {
	now := time.Now()
	rl.mu.Lock()
	defer rl.mu.Unlock()

	b, ok := rl.buckets[ip]
	if !ok {
		if len(rl.buckets) >= maxRateBuckets {
			cutoff := now.Add(-10 * time.Minute)
			for k, existing := range rl.buckets {
				if existing.lastRefill.Before(cutoff) {
					delete(rl.buckets, k)
				}
			}
			if len(rl.buckets) >= maxRateBuckets {
				return false
			}
		}
		rl.buckets[ip] = &bucket{tokens: rl.burst - 1, lastRefill: now}
		return true
	}

	elapsed := now.Sub(b.lastRefill).Seconds()
	b.tokens += elapsed * rl.rate
	if b.tokens > rl.burst {
		b.tokens = rl.burst
	}
	b.lastRefill = now

	if b.tokens < 1 {
		return false
	}
	b.tokens -= 1
	return true
}

func (rl *RateLimiter) cleanupLoop() {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-rl.stopCh:
			return
		case now := <-ticker.C:
			cutoff := now.Add(-10 * time.Minute)
			rl.mu.Lock()
			for ip, b := range rl.buckets {
				if b.lastRefill.Before(cutoff) {
					delete(rl.buckets, ip)
				}
			}
			rl.mu.Unlock()
		}
	}
}

// Middleware rejects excessive requests from a single IP with 429 Too Many Requests.
func (rl *RateLimiter) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !rl.allow(ClientIP(r)) {
			w.Header().Set("Retry-After", "5")
			http.Error(w, "rate limit exceeded, slow down", http.StatusTooManyRequests)
			return
		}
		next.ServeHTTP(w, r)
	})
}

type failRecord struct {
	count       int
	windowStart time.Time
	lockedUntil time.Time
}

const maxBruteForceRecords = 10000

// BruteForceGuard tracks failed auth attempts and temporarily locks out abusive IPs/accounts.
type BruteForceGuard struct {
	mu          sync.Mutex
	records     map[string]*failRecord
	maxAttempts int
	window      time.Duration
	lockout     time.Duration
	stopCh      chan struct{}
	once        sync.Once
}

// NewBruteForceGuard creates a lockout tracker (e.g., 5 failures in 5m -> 5m lockout).
func NewBruteForceGuard(maxAttempts int, window, lockout time.Duration) *BruteForceGuard {
	bf := &BruteForceGuard{
		records:     make(map[string]*failRecord),
		maxAttempts: maxAttempts,
		window:      window,
		lockout:     lockout,
		stopCh:      make(chan struct{}),
	}
	go bf.cleanupLoop()
	return bf
}

// Close stops the brute-force cleanup goroutine.
func (bf *BruteForceGuard) Close() {
	if bf == nil || bf.stopCh == nil {
		return
	}
	bf.once.Do(func() { close(bf.stopCh) })
}

// Check returns whether the key is currently locked out and the remaining duration.
func (bf *BruteForceGuard) Check(key string) (bool, time.Duration) {
	now := time.Now()
	bf.mu.Lock()
	defer bf.mu.Unlock()

	rec, ok := bf.records[key]
	if !ok {
		return false, 0
	}
	if now.Before(rec.lockedUntil) {
		return true, time.Until(rec.lockedUntil)
	}
	return false, 0
}

// RecordFailure increments the failure count and locks out if maxAttempts is reached.
func (bf *BruteForceGuard) RecordFailure(key string) {
	now := time.Now()
	bf.mu.Lock()
	defer bf.mu.Unlock()

	rec, ok := bf.records[key]
	if !ok || now.Sub(rec.windowStart) > bf.window {
		if !ok && len(bf.records) >= maxBruteForceRecords {
			for k, r := range bf.records {
				if now.Sub(r.windowStart) > bf.window && now.After(r.lockedUntil) {
					delete(bf.records, k)
				}
			}
			if len(bf.records) >= maxBruteForceRecords {
				return
			}
		}
		bf.records[key] = &failRecord{
			count:       1,
			windowStart: now,
		}
		return
	}

	rec.count++
	if rec.count >= bf.maxAttempts {
		rec.lockedUntil = now.Add(bf.lockout)
	}
}

// Reset clears failure history after a successful authentication.
func (bf *BruteForceGuard) Reset(key string) {
	bf.mu.Lock()
	delete(bf.records, key)
	bf.mu.Unlock()
}

func (bf *BruteForceGuard) cleanupLoop() {
	ticker := time.NewTicker(10 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-bf.stopCh:
			return
		case now := <-ticker.C:
			bf.mu.Lock()
			for k, rec := range bf.records {
				if now.Sub(rec.windowStart) > bf.window && now.After(rec.lockedUntil) {
					delete(bf.records, k)
				}
			}
			bf.mu.Unlock()
		}
	}
}

// LockoutError writes a 429 response with Retry-After header.
func LockoutError(w http.ResponseWriter, remaining time.Duration) {
	secs := int(remaining.Seconds()) + 1
	w.Header().Set("Retry-After", fmt.Sprintf("%d", secs))
	http.Error(w, fmt.Sprintf("too many failed attempts, try again in %d seconds", secs), http.StatusTooManyRequests)
}
