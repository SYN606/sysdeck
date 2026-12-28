package auth

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestIssueAndVerifyToken(t *testing.T) {
	secret := []byte("0123456789abcdef0123456789abcdef")
	user := UserIdentity{
		Username: "john",
		UID:      1000,
		GID:      1000,
		HomeDir:  "/home/john",
		Shell:    "/bin/bash",
		IsAdmin:  false,
	}

	tok1, err := IssueToken(user, secret, time.Minute)
	if err != nil {
		t.Fatalf("IssueToken failed: %v", err)
	}
	tok2, err := IssueToken(user, secret, time.Minute)
	if err != nil {
		t.Fatalf("second IssueToken failed: %v", err)
	}

	claims1, err := VerifyToken(tok1, secret)
	if err != nil {
		t.Fatalf("VerifyToken failed: %v", err)
	}
	claims2, err := VerifyToken(tok2, secret)
	if err != nil {
		t.Fatalf("second VerifyToken failed: %v", err)
	}

	if claims1.Username != "john" || claims1.UID != 1000 || claims1.IsAdmin {
		t.Fatalf("unexpected identity claims: %+v", claims1.UserIdentity)
	}
	if claims1.ID == "" || claims1.ID == claims2.ID {
		t.Fatalf("expected unique non-empty jti values, got %q and %q", claims1.ID, claims2.ID)
	}

	if _, err := VerifyToken(tok1, []byte("wrong-secret-0123456789abcdef0123")); err == nil {
		t.Fatal("expected VerifyToken to reject wrong secret")
	}

	expiredTok, err := IssueToken(user, secret, -time.Second)
	if err != nil {
		t.Fatalf("IssueToken (expired) failed: %v", err)
	}
	if _, err := VerifyToken(expiredTok, secret); err == nil {
		t.Fatal("expected VerifyToken to reject expired token")
	}
}

func TestTokenRevoker(t *testing.T) {
	var nilRevoker *TokenRevoker
	if nilRevoker.IsRevoked("abc") {
		t.Fatal("nil revoker must report not revoked")
	}
	nilRevoker.Revoke("abc", time.Now().Add(time.Minute))

	tr := &TokenRevoker{revoked: make(map[string]time.Time)}
	if tr.IsRevoked("") {
		t.Fatal("empty jti must not be reported revoked")
	}
	if tr.IsRevoked("unknown") {
		t.Fatal("unknown jti must not be reported revoked")
	}

	tr.Revoke("active-jti", time.Now().Add(time.Minute))
	if !tr.IsRevoked("active-jti") {
		t.Fatal("expected active-jti to be revoked")
	}

	tr.Revoke("expired-jti", time.Now().Add(-time.Second))
	if tr.IsRevoked("expired-jti") {
		t.Fatal("expected expired-jti to no longer count as revoked")
	}
}

func TestMiddlewareRevocation(t *testing.T) {
	secret := []byte("0123456789abcdef0123456789abcdef")
	revoker := &TokenRevoker{revoked: make(map[string]time.Time)}
	user := UserIdentity{Username: "john", UID: 1000, HomeDir: "/home/john"}

	tok, err := IssueToken(user, secret, time.Minute)
	if err != nil {
		t.Fatalf("IssueToken failed: %v", err)
	}
	claims, err := VerifyToken(tok, secret)
	if err != nil {
		t.Fatalf("VerifyToken failed: %v", err)
	}

	protected := Middleware(secret, revoker)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotUser, ok := UserFromContext(r.Context())
		if !ok || gotUser.Username != "john" {
			t.Fatalf("expected user john in context, got %+v (ok=%v)", gotUser, ok)
		}
		if gotClaims, ok := ClaimsFromContext(r.Context()); !ok || gotClaims.ID != claims.ID {
			t.Fatalf("expected claims with jti %q in context", claims.ID)
		}
		w.WriteHeader(http.StatusOK)
	}))

	// Missing cookie
	rec := httptest.NewRecorder()
	protected.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/auth/me", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without cookie, got %d", rec.Code)
	}

	// Valid cookie
	req := httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	req.AddCookie(&http.Cookie{Name: SessionCookieName, Value: tok})
	rec = httptest.NewRecorder()
	protected.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 with valid cookie, got %d", rec.Code)
	}

	// Revoked cookie
	revoker.Revoke(claims.ID, claims.ExpiresAt.Time)
	req2 := httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	req2.AddCookie(&http.Cookie{Name: SessionCookieName, Value: tok})
	rec = httptest.NewRecorder()
	protected.ServeHTTP(rec, req2)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for revoked token, got %d", rec.Code)
	}
}

func TestRequireAdmin(t *testing.T) {
	tests := []struct {
		name     string
		user     *UserIdentity
		wantOK   bool
		wantCode int
	}{
		{name: "missing user", user: nil, wantOK: false, wantCode: http.StatusUnauthorized},
		{name: "non-admin", user: &UserIdentity{Username: "john", IsAdmin: false}, wantOK: false, wantCode: http.StatusForbidden},
		{name: "admin", user: &UserIdentity{Username: "john", IsAdmin: true}, wantOK: true, wantCode: http.StatusOK},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "/api/test", nil)
			if tc.user != nil {
				req = req.WithContext(context.WithValue(req.Context(), userContextKey, *tc.user))
			}
			rec := httptest.NewRecorder()
			_, ok := RequireAdmin(rec, req, false)
			if ok != tc.wantOK {
				t.Fatalf("RequireAdmin ok=%v, want %v", ok, tc.wantOK)
			}
			if !tc.wantOK && rec.Code != tc.wantCode {
				t.Fatalf("status=%d, want %d", rec.Code, tc.wantCode)
			}
		})
	}
}
