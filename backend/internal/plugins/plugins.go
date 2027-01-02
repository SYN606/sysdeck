package plugins

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/user/sysdeck/internal/auth"
	jsonutil "github.com/user/sysdeck/internal/httputil"
)

type Manifest struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Icon        string `json:"icon"`
	Section     string `json:"section"`
	Entry       string `json:"entry"`
	RequiresBin string `json:"requires_bin,omitempty"`
	UnixSocket  string `json:"unix_socket,omitempty"`
	KubeProxy   bool   `json:"kube_proxy,omitempty"`
}

type PluginInfo struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Icon      string `json:"icon"`
	Section   string `json:"section"`
	EntryURL  string `json:"entry_url"`
	HasSocket bool   `json:"has_socket"`
	HasKube   bool   `json:"has_kube"`
}

type discoveredPlugin struct {
	manifest Manifest
	dir      string
}

var validPluginIDRe = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,31}$`)

func pluginSearchDirs(homeDir string) []string {
	dirs := []string{"/usr/share/sysdeck/plugins"}
	if homeDir != "" {
		dirs = append(dirs, filepath.Join(homeDir, ".local", "share", "sysdeck", "plugins"))
	}
	return dirs
}

func loadPluginDir(pluginDir, fallbackID string) (discoveredPlugin, bool) {
	raw, err := os.ReadFile(filepath.Join(pluginDir, "manifest.json"))
	if err != nil {
		return discoveredPlugin{}, false
	}
	var m Manifest
	if err := json.Unmarshal(raw, &m); err != nil {
		return discoveredPlugin{}, false
	}
	if m.ID == "" {
		m.ID = fallbackID
	}
	if !validPluginIDRe.MatchString(m.ID) || strings.TrimSpace(m.Name) == "" {
		return discoveredPlugin{}, false
	}
	if m.Entry == "" {
		m.Entry = "index.html"
	}
	if strings.Contains(m.Entry, "..") || filepath.IsAbs(m.Entry) {
		return discoveredPlugin{}, false
	}
	if m.Section == "" {
		m.Section = "Extensions"
	}
	if m.Icon == "" {
		m.Icon = "puzzle"
	}
	if m.RequiresBin != "" {
		if _, err := exec.LookPath(m.RequiresBin); err != nil {
			return discoveredPlugin{}, false
		}
	}
	return discoveredPlugin{manifest: m, dir: pluginDir}, true
}

func findPlugin(homeDir, id string) (discoveredPlugin, bool) {
	if !validPluginIDRe.MatchString(id) {
		return discoveredPlugin{}, false
	}
	var match discoveredPlugin
	var ok bool
	for _, root := range pluginSearchDirs(homeDir) {
		if p, found := loadPluginDir(filepath.Join(root, id), id); found {
			match = p
			ok = true
		}
	}
	return match, ok
}

func discover(homeDir string) map[string]discoveredPlugin {
	found := make(map[string]discoveredPlugin)
	for _, root := range pluginSearchDirs(homeDir) {
		entries, err := os.ReadDir(root)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if !e.IsDir() {
				continue
			}
			if p, ok := loadPluginDir(filepath.Join(root, e.Name()), e.Name()); ok {
				found[p.manifest.ID] = p
			}
		}
	}
	return found
}

// HandleList returns active discovered Cockpit-style extensions.
func HandleList(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	found := discover(user.HomeDir)

	list := make([]PluginInfo, 0, len(found))
	for _, p := range found {
		list = append(list, PluginInfo{
			ID:        p.manifest.ID,
			Name:      p.manifest.Name,
			Icon:      p.manifest.Icon,
			Section:   p.manifest.Section,
			EntryURL:  "/plugins/" + p.manifest.ID + "/" + strings.TrimPrefix(p.manifest.Entry, "/"),
			HasSocket: p.manifest.UnixSocket != "",
			HasKube:   p.manifest.KubeProxy,
		})
	}
	sort.Slice(list, func(i, j int) bool {
		return list[i].Name < list[j].Name
	})

	jsonutil.WriteJSON(w, http.StatusOK, map[string]any{"plugins": list})
}

// HandleAsset serves static HTML/JS/CSS assets from a plugin directory.
func HandleAsset(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	id := r.PathValue("id")
	p, ok := findPlugin(user.HomeDir, id)
	if !ok {
		http.NotFound(w, r)
		return
	}

	rel := strings.TrimPrefix(r.PathValue("rest"), "/")
	if rel == "" {
		rel = p.manifest.Entry
	}
	cleanTarget := filepath.Clean(filepath.Join(p.dir, rel))
	cleanRoot := filepath.Clean(p.dir) + string(filepath.Separator)
	if cleanTarget != filepath.Clean(p.dir) && !strings.HasPrefix(cleanTarget, cleanRoot) {
		http.Error(w, "forbidden path", http.StatusForbidden)
		return
	}
	if resolvedRoot, err := filepath.EvalSymlinks(p.dir); err == nil {
		if resolvedTarget, err := filepath.EvalSymlinks(cleanTarget); err == nil {
			rootPrefix := resolvedRoot + string(filepath.Separator)
			if resolvedTarget != resolvedRoot && !strings.HasPrefix(resolvedTarget, rootPrefix) {
				http.Error(w, "forbidden path", http.StatusForbidden)
				return
			}
		}
	}
	http.ServeFile(w, r, cleanTarget)
}

func resolveSocketPath(raw, uid string) string {
	if strings.Contains(raw, "$XDG_RUNTIME_DIR") {
		xdg := os.Getenv("XDG_RUNTIME_DIR")
		if xdg == "" && uid != "" {
			xdg = "/run/user/" + uid
		}
		raw = strings.ReplaceAll(raw, "$XDG_RUNTIME_DIR", xdg)
	}
	return filepath.Clean(raw)
}

// HandleSocketProxy proxies HTTP requests to a plugin's declared Unix domain socket (e.g. Podman).
func HandleSocketProxy(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions {
		if _, ok := auth.RequireAdmin(w, r, false); !ok {
			return
		}
	}

	id := r.PathValue("id")
	p, ok := findPlugin(user.HomeDir, id)
	if !ok || p.manifest.UnixSocket == "" {
		http.NotFound(w, r)
		return
	}

	sockPath := resolveSocketPath(p.manifest.UnixSocket, strconv.FormatUint(uint64(user.UID), 10))
	subPath := "/" + strings.TrimPrefix(r.PathValue("rest"), "/")

	proxy := &httputil.ReverseProxy{
		Director: func(req *http.Request) {
			req.URL.Scheme = "http"
			req.URL.Host = "unix"
			req.URL.Path = subPath
			req.URL.RawQuery = r.URL.RawQuery
			req.Host = "localhost"
		},
		Transport: &http.Transport{
			DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
				return (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, "unix", sockPath)
			},
		},
		ErrorHandler: func(rw http.ResponseWriter, _ *http.Request, err error) {
			http.Error(rw, "plugin socket unavailable: "+err.Error(), http.StatusBadGateway)
		},
	}
	proxy.ServeHTTP(w, r)
}

type kubeConfig struct {
	server        string
	caData        []byte
	certData      []byte
	keyData       []byte
	token         string
	skipTLSVerify bool
}

func loadKubeConfig(homeDir string) (*kubeConfig, error) {
	candidates := []string{}
	if env := os.Getenv("KUBECONFIG"); env != "" {
		candidates = append(candidates, env)
	}
	if homeDir != "" {
		candidates = append(candidates, filepath.Join(homeDir, ".kube", "config"))
	}
	candidates = append(candidates, "/etc/kubernetes/admin.conf", "/etc/rancher/k3s/k3s.yaml")

	var raw string
	for _, p := range candidates {
		if b, err := os.ReadFile(p); err == nil {
			raw = string(b)
			break
		}
	}
	if raw == "" {
		return nil, fmt.Errorf("no kubeconfig found")
	}

	cfg := &kubeConfig{}
	for _, line := range strings.Split(raw, "\n") {
		trimmed := strings.TrimSpace(line)
		trimmed = strings.TrimPrefix(trimmed, "- ")
		k, v, ok := strings.Cut(trimmed, ":")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.Trim(strings.TrimSpace(v), `"'`)
		switch k {
		case "server":
			if cfg.server == "" {
				cfg.server = v
			}
		case "insecure-skip-tls-verify":
			if v == "true" {
				cfg.skipTLSVerify = true
			}
		case "certificate-authority-data":
			if len(cfg.caData) == 0 {
				cfg.caData, _ = base64.StdEncoding.DecodeString(v)
			}
		case "client-certificate-data":
			if len(cfg.certData) == 0 {
				cfg.certData, _ = base64.StdEncoding.DecodeString(v)
			}
		case "client-key-data":
			if len(cfg.keyData) == 0 {
				cfg.keyData, _ = base64.StdEncoding.DecodeString(v)
			}
		case "token":
			if cfg.token == "" {
				cfg.token = v
			}
		}
	}
	if cfg.server == "" {
		return nil, fmt.Errorf("kubeconfig missing server URL")
	}
	return cfg, nil
}

// HandleKubeProxy proxies Kubernetes API requests using the user's kubeconfig (Admin for mutations).
func HandleKubeProxy(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions {
		if _, ok := auth.RequireAdmin(w, r, false); !ok {
			return
		}
	}

	id := r.PathValue("id")
	p, ok := findPlugin(user.HomeDir, id)
	if !ok || !p.manifest.KubeProxy {
		http.NotFound(w, r)
		return
	}

	kcfg, err := loadKubeConfig(user.HomeDir)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	target, err := url.Parse(kcfg.server)
	if err != nil {
		http.Error(w, "invalid kubernetes server URL", http.StatusBadRequest)
		return
	}

	tlsCfg := &tls.Config{
		MinVersion:         tls.VersionTLS12,
		InsecureSkipVerify: kcfg.skipTLSVerify,
	}
	if len(kcfg.caData) > 0 {
		pool := x509.NewCertPool()
		if pool.AppendCertsFromPEM(kcfg.caData) {
			tlsCfg.RootCAs = pool
		}
	}
	if len(kcfg.certData) > 0 && len(kcfg.keyData) > 0 {
		if cert, err := tls.X509KeyPair(kcfg.certData, kcfg.keyData); err == nil {
			tlsCfg.Certificates = []tls.Certificate{cert}
		}
	}

	subPath := "/" + strings.TrimPrefix(r.PathValue("rest"), "/")
	proxy := httputil.NewSingleHostReverseProxy(target)
	origDirector := proxy.Director
	proxy.Director = func(req *http.Request) {
		origDirector(req)
		req.URL.Path = subPath
		req.URL.RawQuery = r.URL.RawQuery
		req.Host = target.Host
		if kcfg.token != "" {
			req.Header.Set("Authorization", "Bearer "+kcfg.token)
		}
	}
	proxy.Transport = &http.Transport{TLSClientConfig: tlsCfg}
	proxy.ErrorHandler = func(rw http.ResponseWriter, _ *http.Request, err error) {
		http.Error(rw, "kubernetes api unreachable: "+err.Error(), http.StatusBadGateway)
	}
	proxy.ServeHTTP(w, r)
}
