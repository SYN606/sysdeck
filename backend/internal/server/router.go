package server

import (
	"encoding/json"
	"io/fs"
	"net/http"
	"os"
	"path"
	"strings"
	"time"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/config"
	"github.com/user/sysdeck/internal/files"
	"github.com/user/sysdeck/internal/firewall"
	"github.com/user/sysdeck/internal/httputil"
	"github.com/user/sysdeck/internal/logs"
	"github.com/user/sysdeck/internal/metrics"
	"github.com/user/sysdeck/internal/network"
	"github.com/user/sysdeck/internal/plugins"
	"github.com/user/sysdeck/internal/processes"
	"github.com/user/sysdeck/internal/pty"
	"github.com/user/sysdeck/internal/security"
	"github.com/user/sysdeck/internal/services"
	"github.com/user/sysdeck/internal/ssh"
	"github.com/user/sysdeck/internal/tasks"
	"github.com/user/sysdeck/internal/updater"
	"github.com/user/sysdeck/internal/users"
)

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type elevateRequest struct {
	Password string `json:"password"`
}

// NewRouter wires public, authenticated, and static UI routes with security middleware
// and returns a cleanup function to stop background goroutines on shutdown.
func NewRouter(cfg *config.Config, uiFS fs.FS) (http.Handler, func()) {
	mux := http.NewServeMux()
	revoker := auth.NewTokenRevoker()
	requireAuth := auth.Middleware(cfg.JWTSecret, revoker)
	rateLimiter := security.NewRateLimiter(25, 60)
	bruteForce := security.NewBruteForceGuard(5, 5*time.Minute, 5*time.Minute)

	// Public auth routes
	mux.HandleFunc("GET /api/auth/host", func(w http.ResponseWriter, r *http.Request) {
		hostname, _ := os.Hostname()
		distro, osID, osIDLike := metrics.ReadDistroInfo()
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{
			"hostname":     hostname,
			"distribution": distro,
			"os_id":        osID,
			"os_id_like":   osIDLike,
			"version":      config.Version,
		})
	})

	mux.HandleFunc("POST /api/auth/login", func(w http.ResponseWriter, r *http.Request) {
		ip := security.ClientIP(r)
		if locked, rem := bruteForce.Check("login:" + ip); locked {
			security.LockoutError(w, rem)
			return
		}

		var req loginRequest
		if err := httputil.DecodeJSON(r, &req); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		req.Username = strings.TrimSpace(req.Username)
		if req.Username == "" || len(req.Username) > 64 {
			http.Error(w, "invalid credentials", http.StatusUnauthorized)
			return
		}

		accountKey := "login:" + ip + ":" + req.Username
		if locked, rem := bruteForce.Check(accountKey); locked {
			security.LockoutError(w, rem)
			return
		}

		user, err := auth.AuthenticatePAM(cfg.PAMService, req.Username, req.Password)
		if err != nil {
			bruteForce.RecordFailure("login:" + ip)
			bruteForce.RecordFailure(accountKey)
			http.Error(w, "invalid credentials", http.StatusUnauthorized)
			return
		}

		bruteForce.Reset("login:" + ip)
		bruteForce.Reset(accountKey)

		token, err := auth.IssueToken(*user, cfg.JWTSecret, cfg.SessionTTL)
		if err != nil {
			http.Error(w, "failed to issue session", http.StatusInternalServerError)
			return
		}

		auth.SetSessionCookie(w, token, cfg.SessionTTL, cfg.CookieSecure)
		httputil.WriteJSON(w, http.StatusOK, user)
	})

	mux.HandleFunc("POST /api/auth/logout", func(w http.ResponseWriter, r *http.Request) {
		if cookie, err := r.Cookie(auth.SessionCookieName); err == nil && cookie.Value != "" {
			if claims, err := auth.VerifyToken(cookie.Value, cfg.JWTSecret); err == nil && claims.ExpiresAt != nil {
				revoker.Revoke(claims.ID, claims.ExpiresAt.Time)
			}
		}
		auth.ClearSessionCookie(w, cfg.CookieSecure)
		w.WriteHeader(http.StatusNoContent)
	})

	// Protected API routes
	mux.Handle("GET /api/auth/me", requireAuth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, _ := auth.UserFromContext(r.Context())
		httputil.WriteJSON(w, http.StatusOK, user)
	})))

	mux.Handle("POST /api/auth/elevate", requireAuth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, _ := auth.UserFromContext(r.Context())
		oldClaims, hasOld := auth.ClaimsFromContext(r.Context())
		ip := security.ClientIP(r)
		elevateKey := "elevate:" + ip + ":" + user.Username
		if locked, rem := bruteForce.Check(elevateKey); locked {
			security.LockoutError(w, rem)
			return
		}

		var req elevateRequest
		if err := httputil.DecodeJSON(r, &req); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		if err := auth.VerifySudoPassword(cfg.PAMService, user.Username, req.Password); err != nil {
			bruteForce.RecordFailure(elevateKey)
			http.Error(w, err.Error(), http.StatusForbidden)
			return
		}
		bruteForce.Reset(elevateKey)
		if hasOld && oldClaims.ExpiresAt != nil {
			revoker.Revoke(oldClaims.ID, oldClaims.ExpiresAt.Time)
		}
		user.IsAdmin = true
		token, err := auth.IssueToken(user, cfg.JWTSecret, cfg.SessionTTL)
		if err != nil {
			http.Error(w, "failed to refresh session", http.StatusInternalServerError)
			return
		}
		auth.SetSessionCookie(w, token, cfg.SessionTTL, cfg.CookieSecure)
		httputil.WriteJSON(w, http.StatusOK, user)
	})))

	mux.Handle("POST /api/auth/drop-admin", requireAuth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, _ := auth.UserFromContext(r.Context())
		if oldClaims, ok := auth.ClaimsFromContext(r.Context()); ok && oldClaims.ExpiresAt != nil {
			revoker.Revoke(oldClaims.ID, oldClaims.ExpiresAt.Time)
		}
		user.IsAdmin = false
		token, err := auth.IssueToken(user, cfg.JWTSecret, cfg.SessionTTL)
		if err != nil {
			http.Error(w, "failed to refresh session", http.StatusInternalServerError)
			return
		}
		auth.SetSessionCookie(w, token, cfg.SessionTTL, cfg.CookieSecure)
		httputil.WriteJSON(w, http.StatusOK, user)
	})))

	mux.Handle("GET /api/metrics", requireAuth(http.HandlerFunc(metrics.HandleSnapshot)))
	mux.Handle("GET /api/system/update/check", requireAuth(http.HandlerFunc(updater.HandleCheck)))
	mux.Handle("POST /api/system/update/apply", requireAuth(http.HandlerFunc(updater.HandleApply)))
	mux.Handle("GET /api/plugins", requireAuth(http.HandlerFunc(plugins.HandleList)))
	mux.Handle("GET /plugins/{id}/{rest...}", requireAuth(http.HandlerFunc(plugins.HandleAsset)))
	mux.Handle("/api/plugins/{id}/sock/{rest...}", requireAuth(http.HandlerFunc(plugins.HandleSocketProxy)))
	mux.Handle("/api/plugins/{id}/kube/{rest...}", requireAuth(http.HandlerFunc(plugins.HandleKubeProxy)))
	mux.Handle("GET /api/processes", requireAuth(http.HandlerFunc(processes.HandleSnapshot)))
	mux.Handle("POST /api/processes/signal", requireAuth(http.HandlerFunc(processes.HandleSignal)))
	mux.Handle("GET /api/tasks", requireAuth(http.HandlerFunc(tasks.HandleList)))
	mux.Handle("POST /api/tasks/timer/action", requireAuth(http.HandlerFunc(tasks.HandleTimerAction)))
	mux.Handle("POST /api/tasks/cron", requireAuth(http.HandlerFunc(tasks.HandleCronCreate)))
	mux.Handle("DELETE /api/tasks/cron", requireAuth(http.HandlerFunc(tasks.HandleCronDelete)))
	mux.Handle("GET /api/ssh/status", requireAuth(http.HandlerFunc(ssh.HandleStatus)))
	mux.Handle("POST /api/ssh/keys", requireAuth(http.HandlerFunc(ssh.HandleAddKey)))
	mux.Handle("DELETE /api/ssh/keys", requireAuth(http.HandlerFunc(ssh.HandleRemoveKey)))
	mux.Handle("POST /api/ssh/config", requireAuth(http.HandlerFunc(ssh.HandleUpdateConfig)))
	mux.Handle("GET /api/system/logs", requireAuth(http.HandlerFunc(metrics.HandleLogs)))
	mux.Handle("POST /api/system/hostname", requireAuth(http.HandlerFunc(metrics.HandleSetHostname)))
	mux.Handle("POST /api/system/power", requireAuth(http.HandlerFunc(metrics.HandlePower)))
	mux.Handle("GET /api/system/ssh-keys", requireAuth(http.HandlerFunc(metrics.HandleSSHKeys)))
	mux.Handle("GET /api/logs", requireAuth(http.HandlerFunc(logs.HandleLogs)))
	mux.Handle("GET /api/logs/sources", requireAuth(http.HandlerFunc(logs.HandleSources)))
	mux.Handle("GET /api/logs/dir", requireAuth(http.HandlerFunc(logs.HandleScanDir)))
	mux.Handle("GET /api/services", requireAuth(http.HandlerFunc(services.HandleList)))
	mux.Handle("POST /api/services", requireAuth(http.HandlerFunc(services.HandleCreate)))
	mux.Handle("PUT /api/services", requireAuth(http.HandlerFunc(services.HandleUpdate)))
	mux.Handle("DELETE /api/services", requireAuth(http.HandlerFunc(services.HandleDelete)))
	mux.Handle("GET /api/services/unit", requireAuth(http.HandlerFunc(services.HandleGetUnit)))
	mux.Handle("POST /api/services/validate", requireAuth(http.HandlerFunc(services.HandleValidate)))
	mux.Handle("GET /api/services/logs", requireAuth(http.HandlerFunc(services.HandleLogs)))
	mux.Handle("POST /api/services/action", requireAuth(http.HandlerFunc(services.HandleAction)))
	mux.Handle("GET /api/network/status", requireAuth(http.HandlerFunc(network.HandleStatus)))
	mux.Handle("GET /api/network/stats", requireAuth(http.HandlerFunc(network.HandleStats)))
	mux.Handle("GET /api/network/logs", requireAuth(http.HandlerFunc(network.HandleNetworkLogs)))
	mux.Handle("GET /api/network/connection", requireAuth(http.HandlerFunc(network.HandleConnectionDetails)))
	mux.Handle("PUT /api/network/connection", requireAuth(http.HandlerFunc(network.HandleConnectionUpdate)))
	mux.Handle("DELETE /api/network/connection", requireAuth(http.HandlerFunc(network.HandleDeleteConnection)))
	mux.Handle("POST /api/network/bond", requireAuth(http.HandlerFunc(network.HandleCreateBond)))
	mux.Handle("POST /api/network/team", requireAuth(http.HandlerFunc(network.HandleCreateTeam)))
	mux.Handle("POST /api/network/netplan/use-nm", requireAuth(http.HandlerFunc(network.HandleNetplanUseNM)))
	mux.Handle("POST /api/network/connection/up", requireAuth(network.HandleConnectionAction("up")))
	mux.Handle("POST /api/network/connection/down", requireAuth(network.HandleConnectionAction("down")))
	mux.Handle("POST /api/network/device/connect", requireAuth(network.HandleDeviceAction("connect")))
	mux.Handle("POST /api/network/device/disconnect", requireAuth(network.HandleDeviceAction("disconnect")))
	mux.Handle("GET /api/firewall/status", requireAuth(http.HandlerFunc(firewall.HandleStatus)))
	mux.Handle("POST /api/firewall/start", requireAuth(http.HandlerFunc(firewall.HandleStartService)))
	mux.Handle("POST /api/firewall/zone", requireAuth(http.HandlerFunc(firewall.HandleSetZone)))
	mux.Handle("POST /api/firewall/zone/create", requireAuth(http.HandlerFunc(firewall.HandleCreateZone)))
	mux.Handle("DELETE /api/firewall/zone", requireAuth(http.HandlerFunc(firewall.HandleDeleteZone)))
	mux.Handle("POST /api/firewall/zone/target", requireAuth(http.HandlerFunc(firewall.HandleSetTarget)))
	mux.Handle("POST /api/firewall/zone/masquerade", requireAuth(http.HandlerFunc(firewall.HandleSetMasquerade)))
	mux.Handle("POST /api/firewall/interface/add", requireAuth(firewall.HandleInterfaceAction(true)))
	mux.Handle("POST /api/firewall/interface/remove", requireAuth(firewall.HandleInterfaceAction(false)))
	mux.Handle("POST /api/firewall/port/add", requireAuth(firewall.HandlePortAction(true)))
	mux.Handle("POST /api/firewall/port/remove", requireAuth(firewall.HandlePortAction(false)))
	mux.Handle("POST /api/firewall/service/add", requireAuth(firewall.HandleServiceAction(true)))
	mux.Handle("POST /api/firewall/service/remove", requireAuth(firewall.HandleServiceAction(false)))
	mux.Handle("POST /api/firewall/protocol/add", requireAuth(firewall.HandleProtocolAction(true)))
	mux.Handle("POST /api/firewall/protocol/remove", requireAuth(firewall.HandleProtocolAction(false)))
	mux.Handle("POST /api/firewall/forward/add", requireAuth(http.HandlerFunc(firewall.HandleForwardPortAdd)))
	mux.Handle("POST /api/firewall/forward/remove", requireAuth(http.HandlerFunc(firewall.HandleForwardPortRemove)))
	mux.Handle("GET /api/system/users-groups", requireAuth(http.HandlerFunc(users.HandleList)))
	mux.Handle("POST /api/system/users", requireAuth(http.HandlerFunc(users.HandleCreateUser)))
	mux.Handle("PUT /api/system/users", requireAuth(http.HandlerFunc(users.HandleUpdateUser)))
	mux.Handle("DELETE /api/system/users", requireAuth(http.HandlerFunc(users.HandleDeleteUser)))
	mux.Handle("POST /api/system/groups", requireAuth(http.HandlerFunc(users.HandleCreateGroup)))
	mux.Handle("DELETE /api/system/groups", requireAuth(http.HandlerFunc(users.HandleDeleteGroup)))
	mux.Handle("GET /api/files", requireAuth(http.HandlerFunc(files.HandleList)))
	mux.Handle("GET /api/files/mounts", requireAuth(http.HandlerFunc(files.HandleMounts)))
	mux.Handle("GET /api/files/read", requireAuth(http.HandlerFunc(files.HandleRead)))
	mux.Handle("POST /api/files/write", requireAuth(http.HandlerFunc(files.HandleWrite)))
	mux.Handle("POST /api/files/mkdir", requireAuth(http.HandlerFunc(files.HandleMkdir)))
	mux.Handle("POST /api/files/chmod", requireAuth(http.HandlerFunc(files.HandleChmod)))
	mux.Handle("POST /api/files/rename", requireAuth(http.HandlerFunc(files.HandleRename)))
	mux.Handle("POST /api/files/copy", requireAuth(http.HandlerFunc(files.HandleCopy)))
	mux.Handle("POST /api/files/move", requireAuth(http.HandlerFunc(files.HandleMove)))
	mux.Handle("POST /api/files/upload", requireAuth(http.HandlerFunc(files.HandleUpload)))
	mux.Handle("GET /api/files/download", requireAuth(http.HandlerFunc(files.HandleDownload)))
	mux.Handle("GET /api/files/stream", requireAuth(http.HandlerFunc(files.HandleStream)))
	mux.Handle("GET /api/files/media/capabilities", requireAuth(http.HandlerFunc(files.HandleMediaCapabilities)))
	mux.Handle("POST /api/files/media/hls", requireAuth(http.HandlerFunc(files.HandleMediaHLSStart)))
	mux.Handle("GET /api/files/media/hls/{id}/{file}", requireAuth(http.HandlerFunc(files.HandleMediaHLSFile)))
	mux.Handle("DELETE /api/files/media/hls/{id}", requireAuth(http.HandlerFunc(files.HandleMediaHLSStop)))
	mux.Handle("POST /api/files/compress", requireAuth(http.HandlerFunc(files.HandleCompress)))
	mux.Handle("POST /api/files/extract", requireAuth(http.HandlerFunc(files.HandleExtract)))
	mux.Handle("POST /api/files/zip-download", requireAuth(http.HandlerFunc(files.HandleZipDownload)))
	mux.Handle("DELETE /api/files", requireAuth(http.HandlerFunc(files.HandleDelete)))
	mux.Handle("GET /api/ws/terminal", requireAuth(http.HandlerFunc(pty.HandleWebSocket)))

	// Embedded frontend SPA fallback
	if uiFS != nil {
		fileServer := http.FileServer(http.FS(uiFS))
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			clean := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
			if clean == "" {
				clean = "index.html"
			}
			if _, err := fs.Stat(uiFS, clean); err != nil {
				r2 := r.Clone(r.Context())
				r2.URL.Path = "/"
				fileServer.ServeHTTP(w, r2)
				return
			}
			fileServer.ServeHTTP(w, r)
		})
	}

	// Global middleware chain: Security Headers -> Rate Limiter -> CSRF Origin Check -> Body Cap -> Router
	handler := security.HeadersMiddleware(
		rateLimiter.Middleware(
			security.SameOriginMiddleware(
				security.MaxBodyMiddleware(2 << 20)(mux),
			),
		),
	)
	cleanup := func() {
		revoker.Close()
		rateLimiter.Close()
		bruteForce.Close()
	}
	return handler, cleanup
}
