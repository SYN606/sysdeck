package auth

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

const SessionCookieName = "sysdeck_session"

// UserIdentity represents an authenticated Linux user.
type UserIdentity struct {
	Username string `json:"username"`
	UID      uint32 `json:"uid"`
	GID      uint32 `json:"gid"`
	HomeDir  string `json:"home_dir"`
	Shell    string `json:"shell"`
	IsAdmin  bool   `json:"is_admin"`
}

// Claims embeds UserIdentity into standard JWT claims.
type Claims struct {
	UserIdentity
	jwt.RegisteredClaims
}

// TokenRevoker tracks revoked JWT IDs (jti) until they naturally expire.
type TokenRevoker struct {
	mu      sync.RWMutex
	revoked map[string]time.Time
	stopCh  chan struct{}
	once    sync.Once
}

// NewTokenRevoker creates an in-memory revocation store with periodic expiry cleanup.
func NewTokenRevoker() *TokenRevoker {
	tr := &TokenRevoker{
		revoked: make(map[string]time.Time),
		stopCh:  make(chan struct{}),
	}
	go tr.cleanupLoop()
	return tr
}

// Close stops the background cleanup goroutine.
func (tr *TokenRevoker) Close() {
	if tr == nil || tr.stopCh == nil {
		return
	}
	tr.once.Do(func() { close(tr.stopCh) })
}

// Revoke marks a JWT ID as invalid until expiresAt.
func (tr *TokenRevoker) Revoke(jti string, expiresAt time.Time) {
	if tr == nil || jti == "" {
		return
	}
	tr.mu.Lock()
	tr.revoked[jti] = expiresAt
	tr.mu.Unlock()
}

// IsRevoked reports whether the given JWT ID has been revoked.
func (tr *TokenRevoker) IsRevoked(jti string) bool {
	if tr == nil || jti == "" {
		return false
	}
	tr.mu.RLock()
	exp, found := tr.revoked[jti]
	tr.mu.RUnlock()
	if !found {
		return false
	}
	return time.Now().Before(exp)
}

func (tr *TokenRevoker) cleanupLoop() {
	ticker := time.NewTicker(10 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-tr.stopCh:
			return
		case now := <-ticker.C:
			tr.mu.Lock()
			for jti, exp := range tr.revoked {
				if now.After(exp) {
					delete(tr.revoked, jti)
				}
			}
			tr.mu.Unlock()
		}
	}
}

func generateJTI() (string, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

// IssueToken creates a signed HS256 JWT with a unique jti for the authenticated user.
func IssueToken(user UserIdentity, secret []byte, ttl time.Duration) (string, error) {
	jti, err := generateJTI()
	if err != nil {
		return "", err
	}
	now := time.Now()
	claims := Claims{
		UserIdentity: user,
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        jti,
			Subject:   user.Username,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(ttl)),
		},
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString(secret)
}

// VerifyToken validates a JWT string and returns the embedded Claims.
func VerifyToken(tokenStr string, secret []byte) (*Claims, error) {
	token, err := jwt.ParseWithClaims(tokenStr, &Claims{}, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("unexpected signing method")
		}
		return secret, nil
	})
	if err != nil {
		return nil, err
	}
	claims, ok := token.Claims.(*Claims)
	if !ok || !token.Valid {
		return nil, errors.New("invalid token claims")
	}
	return claims, nil
}

// SetSessionCookie writes the signed JWT into an HTTP-only session cookie.
func SetSessionCookie(w http.ResponseWriter, token string, ttl time.Duration, secure bool) {
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    token,
		Path:     "/",
		MaxAge:   int(ttl.Seconds()),
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	})
}

// ClearSessionCookie expires the session cookie.
func ClearSessionCookie(w http.ResponseWriter, secure bool) {
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	})
}
