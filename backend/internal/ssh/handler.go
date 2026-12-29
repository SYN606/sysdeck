package ssh

import (
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/cmdexec"
	"github.com/user/sysdeck/internal/httputil"
)

type SessionEntry struct {
	User string `json:"user"`
	TTY  string `json:"tty"`
	Time string `json:"time"`
	From string `json:"from"`
}

type AuthKey struct {
	Type    string `json:"type"`
	Preview string `json:"preview"`
	Comment string `json:"comment"`
	Raw     string `json:"raw"`
}

type SSHDSettings struct {
	Port                   string `json:"port"`
	PasswordAuthentication string `json:"password_authentication"`
	PermitRootLogin        string `json:"permit_root_login"`
	PubkeyAuthentication   string `json:"pubkey_authentication"`
	ServiceActive          bool   `json:"service_active"`
}

func authKeysPath(homeDir string) string {
	return filepath.Join(homeDir, ".ssh", "authorized_keys")
}

func parseSSHDConfig() SSHDSettings {
	cfg := SSHDSettings{
		Port:                   "22",
		PasswordAuthentication: "yes",
		PermitRootLogin:        "prohibit-password",
		PubkeyAuthentication:   "yes",
	}

	paths := []string{"/etc/ssh/sshd_config"}
	if entries, err := os.ReadDir("/etc/ssh/sshd_config.d"); err == nil {
		for _, e := range entries {
			if !e.IsDir() && strings.HasSuffix(e.Name(), ".conf") {
				paths = append(paths, filepath.Join("/etc/ssh/sshd_config.d", e.Name()))
			}
		}
	}

	for _, p := range paths {
		data, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		for _, line := range strings.Split(string(data), "\n") {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" || strings.HasPrefix(trimmed, "#") {
				continue
			}
			fields := strings.Fields(trimmed)
			if len(fields) < 2 {
				continue
			}
			key := strings.ToLower(fields[0])
			val := strings.ToLower(fields[1])
			switch key {
			case "port":
				cfg.Port = fields[1]
			case "passwordauthentication":
				cfg.PasswordAuthentication = val
			case "permitrootlogin":
				cfg.PermitRootLogin = val
			case "pubkeyauthentication":
				cfg.PubkeyAuthentication = val
			}
		}
	}
	return cfg
}

// HandleStatus returns active terminal/SSH sessions, authorized_keys, and sshd settings.
func HandleStatus(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFromContext(ctx)

	sessions := []SessionEntry{}
	if out, err := cmdexec.Output(ctx, 4*time.Second, "who"); err == nil {
		for _, line := range strings.Split(string(out), "\n") {
			fields := strings.Fields(line)
			if len(fields) < 3 {
				continue
			}
			from := "local"
			if len(fields) >= 5 {
				from = strings.Trim(fields[len(fields)-1], "()")
			}
			timeStr := fields[2]
			if len(fields) >= 4 {
				timeStr += " " + fields[3]
			}
			sessions = append(sessions, SessionEntry{
				User: fields[0],
				TTY:  fields[1],
				Time: timeStr,
				From: from,
			})
		}
	}

	keys := []AuthKey{}
	if data, err := os.ReadFile(authKeysPath(user.HomeDir)); err == nil {
		for _, line := range strings.Split(string(data), "\n") {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" || strings.HasPrefix(trimmed, "#") {
				continue
			}
			fields := strings.Fields(trimmed)
			if len(fields) < 2 {
				continue
			}
			keyData := fields[1]
			preview := keyData
			if len(keyData) > 24 {
				preview = keyData[:12] + "..." + keyData[len(keyData)-8:]
			}
			comment := ""
			if len(fields) >= 3 {
				comment = strings.Join(fields[2:], " ")
			}
			keys = append(keys, AuthKey{
				Type:    fields[0],
				Preview: preview,
				Comment: comment,
				Raw:     trimmed,
			})
		}
	}

	sshd := parseSSHDConfig()
	for _, unit := range []string{"ssh", "sshd"} {
		if out, err := cmdexec.Output(ctx, 2*time.Second, "systemctl", "is-active", unit); err == nil && strings.TrimSpace(string(out)) == "active" {
			sshd.ServiceActive = true
			break
		}
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"sessions":        sessions,
		"authorized_keys": keys,
		"sshd":            sshd,
	})
}

func isValidPublicKey(key string) bool {
	if key == "" || strings.ContainsAny(key, "\r\n") {
		return false
	}
	fields := strings.Fields(key)
	if len(fields) < 2 {
		return false
	}
	switch fields[0] {
	case "ssh-ed25519", "ssh-rsa", "ecdsa-sha2-nistp256", "ecdsa-sha2-nistp384", "ecdsa-sha2-nistp521", "sk-ssh-ed25519@openssh.com":
		return len(fields[1]) >= 20
	default:
		return false
	}
}

// HandleAddKey appends an SSH public key to the current user's ~/.ssh/authorized_keys.
func HandleAddKey(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	var req struct {
		Key string `json:"key"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	key := strings.TrimSpace(req.Key)
	if !isValidPublicKey(key) {
		http.Error(w, "invalid SSH public key format", http.StatusBadRequest)
		return
	}

	sshDir := filepath.Join(user.HomeDir, ".ssh")
	if err := os.MkdirAll(sshDir, 0700); err != nil {
		http.Error(w, "failed to create ~/.ssh: "+err.Error(), http.StatusInternalServerError)
		return
	}
	p := authKeysPath(user.HomeDir)
	existing, _ := os.ReadFile(p)
	content := strings.TrimRight(string(existing), "\r\n")
	if content != "" {
		content += "\n"
	}
	content += key + "\n"

	if err := os.WriteFile(p, []byte(content), 0600); err != nil {
		http.Error(w, "failed to write authorized_keys: "+err.Error(), http.StatusInternalServerError)
		return
	}
	httputil.WriteJSON(w, http.StatusCreated, map[string]string{"status": "added"})
}

// HandleRemoveKey removes a matching SSH public key from ~/.ssh/authorized_keys.
func HandleRemoveKey(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	var req struct {
		Raw string `json:"raw"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil || strings.TrimSpace(req.Raw) == "" {
		http.Error(w, "raw key is required", http.StatusBadRequest)
		return
	}
	target := strings.TrimSpace(req.Raw)
	p := authKeysPath(user.HomeDir)
	data, err := os.ReadFile(p)
	if err != nil {
		http.Error(w, "authorized_keys not found", http.StatusNotFound)
		return
	}

	var kept []string
	removed := false
	for _, line := range strings.Split(string(data), "\n") {
		if !removed && strings.TrimSpace(line) == target {
			removed = true
			continue
		}
		if strings.TrimSpace(line) != "" {
			kept = append(kept, strings.TrimRight(line, "\r"))
		}
	}
	if !removed {
		http.Error(w, "key not found", http.StatusNotFound)
		return
	}
	out := strings.Join(kept, "\n")
	if out != "" {
		out += "\n"
	}
	if err := os.WriteFile(p, []byte(out), 0600); err != nil {
		http.Error(w, "failed to update authorized_keys: "+err.Error(), http.StatusInternalServerError)
		return
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "removed"})
}

// HandleUpdateConfig writes validated sshd overrides and reloads sshd (Admin + root required).
func HandleUpdateConfig(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}
	var req struct {
		Port                   string `json:"port"`
		PasswordAuthentication string `json:"password_authentication"`
		PermitRootLogin        string `json:"permit_root_login"`
		PubkeyAuthentication   string `json:"pubkey_authentication"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	portNum, err := strconv.Atoi(strings.TrimSpace(req.Port))
	if err != nil || portNum < 1 || portNum > 65535 {
		http.Error(w, "port must be between 1 and 65535", http.StatusBadRequest)
		return
	}
	if req.PasswordAuthentication != "yes" && req.PasswordAuthentication != "no" {
		http.Error(w, "invalid PasswordAuthentication value", http.StatusBadRequest)
		return
	}
	if req.PubkeyAuthentication != "yes" && req.PubkeyAuthentication != "no" {
		http.Error(w, "invalid PubkeyAuthentication value", http.StatusBadRequest)
		return
	}
	switch req.PermitRootLogin {
	case "yes", "no", "prohibit-password":
	default:
		http.Error(w, "invalid PermitRootLogin value", http.StatusBadRequest)
		return
	}

	confContent := strings.Join([]string{
		"# Managed by SysDeck",
		"Port " + strconv.Itoa(portNum),
		"PasswordAuthentication " + req.PasswordAuthentication,
		"PermitRootLogin " + req.PermitRootLogin,
		"PubkeyAuthentication " + req.PubkeyAuthentication,
		"",
	}, "\n")

	confPath := "/etc/ssh/sshd_config.d/99-sysdeck.conf"
	if err := os.MkdirAll("/etc/ssh/sshd_config.d", 0755); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	if err := os.WriteFile(confPath, []byte(confContent), 0644); err != nil {
		http.Error(w, "failed to write sshd config: "+err.Error(), http.StatusInternalServerError)
		return
	}

	ctx := r.Context()
	if out, err := cmdexec.CombinedOutput(ctx, 5*time.Second, "sshd", "-t"); err != nil {
		_ = os.Remove(confPath)
		http.Error(w, "sshd config validation failed: "+strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}

	for _, unit := range []string{"ssh", "sshd"} {
		_, _ = cmdexec.CombinedOutput(ctx, 10*time.Second, "systemctl", "reload", unit)
	}
	resp := map[string]string{"status": "updated"}
	if mainCfg, err := os.ReadFile("/etc/ssh/sshd_config"); err == nil && !strings.Contains(string(mainCfg), "sshd_config.d") {
		resp["warning"] = "/etc/ssh/sshd_config may not include /etc/ssh/sshd_config.d/*.conf; verify Include directive"
	}
	httputil.WriteJSON(w, http.StatusOK, resp)
}
