package security

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestRateLimiterAndCap(t *testing.T) {
	rl := NewRateLimiter(1, 2)
	defer rl.Close()

	if !rl.allow("10.0.0.1") || !rl.allow("10.0.0.1") {
		t.Fatal("expected initial burst to be allowed")
	}
	if rl.allow("10.0.0.1") {
		t.Fatal("expected 3rd immediate request to be rate-limited")
	}
}

func TestBruteForceGuard(t *testing.T) {
	bf := NewBruteForceGuard(2, time.Minute, time.Minute)
	defer bf.Close()

	bf.RecordFailure("user:1.2.3.4")
	if locked, _ := bf.Check("user:1.2.3.4"); locked {
		t.Fatal("should not be locked after 1 failure")
	}
	bf.RecordFailure("user:1.2.3.4")
	if locked, _ := bf.Check("user:1.2.3.4"); !locked {
		t.Fatal("expected lockout after 2 failures")
	}
	bf.Reset("user:1.2.3.4")
	if locked, _ := bf.Check("user:1.2.3.4"); locked {
		t.Fatal("expected reset to clear lockout")
	}
}

func TestSameOriginMiddleware(t *testing.T) {
	okHandler := SameOriginMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	req := httptest.NewRequest(http.MethodPost, "/api/files/mkdir", nil)
	req.Host = "localhost:9090"
	req.Header.Set("Origin", "https://evil.example")
	rec := httptest.NewRecorder()
	okHandler.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-origin Origin, got %d", rec.Code)
	}

	req2 := httptest.NewRequest(http.MethodPost, "/api/files/mkdir", nil)
	req2.Host = "localhost:9090"
	req2.Header.Set("Sec-Fetch-Site", "cross-site")
	rec2 := httptest.NewRecorder()
	okHandler.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for Sec-Fetch-Site cross-site, got %d", rec2.Code)
	}
}
