package auth

import (
	"context"
	"net/http"
)

type contextKey string

const userContextKey contextKey = "sysdeck_user"

// Middleware validates the session cookie and attaches UserIdentity to the request context.
func Middleware(secret []byte) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cookie, err := r.Cookie(SessionCookieName)
			if err != nil || cookie.Value == "" {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}

			claims, err := VerifyToken(cookie.Value, secret)
			if err != nil {
				http.Error(w, "invalid or expired session", http.StatusUnauthorized)
				return
			}

			ctx := context.WithValue(r.Context(), userContextKey, claims.UserIdentity)
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// UserFromContext retrieves the authenticated UserIdentity from the request context.
func UserFromContext(ctx context.Context) (UserIdentity, bool) {
	u, ok := ctx.Value(userContextKey).(UserIdentity)
	return u, ok
}
