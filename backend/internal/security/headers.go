package security

import (
	"net/http"
	"net/url"
	"strings"
)

// HeadersMiddleware sets strict anti-clickjacking, XSS, MIME-sniffing, and CSP headers.
func HeadersMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		isPlugin := strings.HasPrefix(r.URL.Path, "/plugins/")
		frameOpt := "DENY"
		frameAncestors := "'none'"
		scriptSrc := "script-src 'self'; "
		if isPlugin {
			frameOpt = "SAMEORIGIN"
			frameAncestors = "'self'"
			scriptSrc = "script-src 'self' 'unsafe-inline'; "
		}
		h.Set("X-Frame-Options", frameOpt)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		h.Set("Content-Security-Policy",
			"default-src 'self'; "+
				scriptSrc+
				"style-src 'self' 'unsafe-inline'; "+
				"img-src 'self' data: blob:; "+
				"font-src 'self' data:; "+
				"connect-src 'self' ws: wss:; "+
				"frame-src 'self'; "+
				"frame-ancestors "+frameAncestors+"; "+
				"base-uri 'self'; "+
				"form-action 'self'")

		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
			h.Set("Pragma", "no-cache")
		}

		next.ServeHTTP(w, r)
	})
}

// SameOriginMiddleware blocks cross-origin state-changing API requests (CSRF protection).
func SameOriginMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost ||
			r.Method == http.MethodPut ||
			r.Method == http.MethodPatch ||
			r.Method == http.MethodDelete {
			if strings.EqualFold(r.Header.Get("Sec-Fetch-Site"), "cross-site") {
				http.Error(w, "cross-site request blocked", http.StatusForbidden)
				return
			}
			origin := r.Header.Get("Origin")
			if origin != "" {
				u, err := url.Parse(origin)
				if err != nil || !strings.EqualFold(u.Host, r.Host) {
					http.Error(w, "cross-origin request blocked", http.StatusForbidden)
					return
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}

// MaxBodyMiddleware caps non-upload request bodies to prevent memory-exhaustion DoS.
func MaxBodyMiddleware(maxBytes int64) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/api/files/upload" && r.URL.Path != "/api/files/write" && r.Body != nil {
				r.Body = http.MaxBytesReader(w, r.Body, maxBytes)
			}
			next.ServeHTTP(w, r)
		})
	}
}
