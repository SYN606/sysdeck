package auth

import (
	"context"
	"net/http"
	"os"
)

type contextKey string

const (
	userContextKey   contextKey = "sysdeck_user"
	claimsContextKey contextKey = "sysdeck_claims"
)

// Middleware validates the session cookie, checks revocation, and attaches identity/claims to context.
func Middleware(secret []byte, revoker *TokenRevoker) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cookie, err := r.Cookie(SessionCookieName)
			if err != nil || cookie.Value == "" {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}

			claims, err := VerifyToken(cookie.Value, secret)
			if err != nil || revoker.IsRevoked(claims.ID) {
				http.Error(w, "invalid or expired session", http.StatusUnauthorized)
				return
			}

			ctx := context.WithValue(r.Context(), userContextKey, claims.UserIdentity)
			ctx = context.WithValue(ctx, claimsContextKey, claims)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// UserFromContext retrieves the authenticated UserIdentity from the request context.
func UserFromContext(ctx context.Context) (UserIdentity, bool) {
	u, ok := ctx.Value(userContextKey).(UserIdentity)
	return u, ok
}

// ClaimsFromContext retrieves the full JWT Claims from the request context.
func ClaimsFromContext(ctx context.Context) (*Claims, bool) {
	c, ok := ctx.Value(claimsContextKey).(*Claims)
	return c, ok
}

// RequireAdmin verifies that the caller has elevated Admin privileges (and optionally root euid).
func RequireAdmin(w http.ResponseWriter, r *http.Request, needRoot bool) (UserIdentity, bool) {
	caller, ok := UserFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return UserIdentity{}, false
	}
	if !caller.IsAdmin {
		http.Error(w, "administrative (sudo) access required", http.StatusForbidden)
		return UserIdentity{}, false
	}
	if needRoot && os.Geteuid() != 0 {
		http.Error(w, "permission denied: run SysDeck with sudo (sudo ./bin/sysdeck) for this action", http.StatusForbidden)
		return UserIdentity{}, false
	}
	return caller, true
}
