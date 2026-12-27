package security

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestHeadersMiddleware(t *testing.T) {
	handler := HeadersMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	req := httptest.NewRequest(http.MethodGet, "/api/metrics", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if got := rec.Header().Get("X-Frame-Options"); got != "DENY" {
		t.Fatalf("expected X-Frame-Options=DENY, got %q", got)
	}
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Fatalf("expected X-Content-Type-Options=nosniff, got %q", got)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Fatalf("expected Cache-Control=no-store, got %q", got)
	}
}

func TestSameOriginMiddleware(t *testing.T) {
	handler := SameOriginMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	// Cross-origin POST should be blocked
	req := httptest.NewRequest(http.MethodPost, "/api/auth/login", nil)
	req.Host = "localhost:9090"
	req.Header.Set("Origin", "https://evil.example")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-origin POST, got %d", rec.Code)
	}

	// Same-origin POST should pass
	req2 := httptest.NewRequest(http.MethodPost, "/api/auth/login", nil)
	req2.Host = "localhost:9090"
	req2.Header.Set("Origin", "http://localhost:9090")
	rec2 := httptest.NewRecorder()
	handler.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusOK {
		t.Fatalf("expected 200 for same-origin POST, got %d", rec2.Code)
	}
}

func TestBruteForceGuard(t *testing.T) {
	bf := NewBruteForceGuard(3, time.Minute, time.Minute)
	key := "login:127.0.0.1:alice"

	for i := 0; i < 3; i++ {
		if locked, _ := bf.Check(key); locked {
			t.Fatalf("should not be locked before 3 failures (attempt %d)", i)
		}
		bf.RecordFailure(key)
	}

	if locked, _ := bf.Check(key); !locked {
		t.Fatal("expected lockout after 3 failures")
	}

	bf.Reset(key)
	if locked, _ := bf.Check(key); locked {
		t.Fatal("expected lockout cleared after Reset")
	}
}
