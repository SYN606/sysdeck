package auth

import (
	"testing"
	"time"
)

func TestIssueVerifyAndRevokeToken(t *testing.T) {
	secret := []byte("0123456789abcdef0123456789abcdef")
	user := UserIdentity{
		Username: "alice",
		UID:      1000,
		GID:      1000,
		HomeDir:  "/home/alice",
		Shell:    "/bin/bash",
		IsAdmin:  true,
	}

	tok, err := IssueToken(user, secret, time.Hour)
	if err != nil {
		t.Fatalf("IssueToken failed: %v", err)
	}

	claims, err := VerifyToken(tok, secret)
	if err != nil {
		t.Fatalf("VerifyToken failed: %v", err)
	}
	if claims.Username != "alice" || !claims.IsAdmin || claims.ID == "" {
		t.Fatalf("unexpected claims: %+v", claims)
	}

	if _, err := VerifyToken(tok, []byte("wrong-secret-0123456789abcdef01")); err == nil {
		t.Fatal("expected VerifyToken to fail with wrong secret")
	}

	revoker := NewTokenRevoker()
	defer revoker.Close()

	if revoker.IsRevoked(claims.ID) {
		t.Fatal("token should not be revoked initially")
	}
	revoker.Revoke(claims.ID, time.Now().Add(time.Minute))
	if !revoker.IsRevoked(claims.ID) {
		t.Fatal("token should be revoked after Revoke()")
	}
}
