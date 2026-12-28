package services

import (
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/cmdexec"
	"github.com/user/sysdeck/internal/httputil"
)

var (
	validServiceRe    = regexp.MustCompile(`^[a-zA-Z0-9_.@-]{1,128}$`)
	validNewServiceRe = regexp.MustCompile(`^[a-zA-Z0-9_.-]{1,64}$`)
	validUserRe       = regexp.MustCompile(`^[a-z_][a-z0-9_-]{0,31}$`)
	allowedActions    = map[string]bool{
		"start":   true,
		"stop":    true,
		"restart": true,
		"reload":  true,
		"enable":  true,
		"disable": true,
	}
	allowedRestarts = map[string]bool{
		"no":          true,
		"on-failure":  true,
		"always":      true,
		"on-abnormal": true,
		"on-abort":    true,
	}
)

type ServiceInfo struct {
	Name        string `json:"name"`
	LoadState   string `json:"load_state"`
	ActiveState string `json:"active_state"`
	SubState    string `json:"sub_state"`
	Enabled     string `json:"enabled"`
	Autostart   bool   `json:"autostart"`
	IsCustom    bool   `json:"is_custom"`
	Description string `json:"description"`
}

func isCustomServiceUnit(name string) bool {
	info, err := os.Lstat(filepath.Join("/etc/systemd/system", name))
	return err == nil && info.Mode().IsRegular()
}

// HandleList returns systemd services with running/stopped/failed/autostart states.
func HandleList(w http.ResponseWriter, r *http.Request) {
	if _, err := exec.LookPath("systemctl"); err != nil {
		httputil.WriteJSON(w, http.StatusOK, map[string]any{
			"available": false,
			"reason":    "systemd (systemctl) is not installed on this system.",
		})
		return
	}

	ctx := r.Context()
	// Check if systemd is PID 1 / active on this host.
	if out, err := cmdexec.CombinedOutput(ctx, 5*time.Second, "systemctl", "is-system-running"); err != nil {
		state := strings.TrimSpace(string(out))
		if state == "" || strings.Contains(state, "not been booted with systemd") || strings.Contains(state, "offline") {
			httputil.WriteJSON(w, http.StatusOK, map[string]any{
				"available": false,
				"reason":    "systemd is not running as the init system on this host.",
			})
			return
		}
	}

	unitsOut, err := cmdexec.Output(
		ctx, 10*time.Second,
		"systemctl", "list-units", "--type=service", "--all", "--no-pager", "--no-legend", "--plain",
	)
	if err != nil {
		httputil.WriteJSON(w, http.StatusOK, map[string]any{
			"available": false,
			"reason":    "Unable to query systemd units.",
		})
		return
	}

	unitFilesOut, _ := cmdexec.Output(
		ctx, 10*time.Second,
		"systemctl", "list-unit-files", "--type=service", "--no-pager", "--no-legend", "--plain",
	)

	services := mergeSystemdServices(string(unitsOut), string(unitFilesOut))

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"available": true,
		"services":  services,
	})
}

func mergeSystemdServices(unitsRaw, unitFilesRaw string) []ServiceInfo {
	enabledMap := make(map[string]string)
	for _, line := range strings.Split(unitFilesRaw, "\n") {
		fields := strings.Fields(line)
		if len(fields) >= 2 && strings.HasSuffix(fields[0], ".service") {
			enabledMap[fields[0]] = fields[1]
		}
	}

	byName := make(map[string]*ServiceInfo)
	for _, line := range strings.Split(unitsRaw, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		fields := strings.Fields(trimmed)
		if len(fields) < 4 || !strings.HasSuffix(fields[0], ".service") {
			continue
		}
		name := fields[0]
		desc := ""
		if len(fields) > 4 {
			desc = strings.Join(fields[4:], " ")
		}
		enState := enabledMap[name]
		if enState == "" {
			enState = "static"
		}
		byName[name] = &ServiceInfo{
			Name:        name,
			LoadState:   fields[1],
			ActiveState: fields[2],
			SubState:    fields[3],
			Enabled:     enState,
			Autostart:   enState == "enabled" || enState == "enabled-runtime",
			IsCustom:    isCustomServiceUnit(name),
			Description: desc,
		}
	}

	// Include disabled/stopped unit-files that aren't currently loaded in list-units.
	for name, enState := range enabledMap {
		if _, exists := byName[name]; exists {
			continue
		}
		byName[name] = &ServiceInfo{
			Name:        name,
			LoadState:   "not-loaded",
			ActiveState: "inactive",
			SubState:    "dead",
			Enabled:     enState,
			Autostart:   enState == "enabled" || enState == "enabled-runtime",
			IsCustom:    isCustomServiceUnit(name),
			Description: "",
		}
	}

	list := make([]ServiceInfo, 0, len(byName))
	for _, svc := range byName {
		list = append(list, *svc)
	}

	sort.Slice(list, func(i, j int) bool {
		return list[i].Name < list[j].Name
	})
	return list
}

// HandleLogs returns recent journalctl logs and systemctl status for a service.
func HandleLogs(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimSpace(r.URL.Query().Get("name"))
	if !validServiceRe.MatchString(name) {
		http.Error(w, "invalid service name", http.StatusBadRequest)
		return
	}

	ctx := r.Context()
	statusOut, _ := cmdexec.CombinedOutput(ctx, 5*time.Second, "systemctl", "status", name, "--no-pager", "-n", "0")
	logsOut, _ := cmdexec.CombinedOutput(ctx, 5*time.Second, "journalctl", "-u", name, "-n", "80", "--no-pager")

	httputil.WriteJSON(w, http.StatusOK, map[string]string{
		"name":   name,
		"status": strings.TrimSpace(string(statusOut)),
		"logs":   strings.TrimSpace(string(logsOut)),
	})
}

// HandleAction executes start/stop/restart/reload/enable/disable on a systemd service (Admin + root required).
func HandleAction(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}

	var req struct {
		Name   string `json:"name"`
		Action string `json:"action"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	name := strings.TrimSpace(req.Name)
	action := strings.TrimSpace(req.Action)
	if !validServiceRe.MatchString(name) || !allowedActions[action] {
		http.Error(w, "invalid service name or action", http.StatusBadRequest)
		return
	}

	if out, err := cmdexec.CombinedOutput(r.Context(), 25*time.Second, "systemctl", action, name); err != nil {
		http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

type createServiceRequest struct {
	Name             string `json:"name"`
	Description      string `json:"description"`
	ExecStart        string `json:"exec_start"`
	WorkingDirectory string `json:"working_directory"`
	User             string `json:"user"`
	Restart          string `json:"restart"`
	After            string `json:"after"`
	Environment      string `json:"environment"`
	Autostart        bool   `json:"autostart"`
	StartNow         bool   `json:"start_now"`
}

func normalizeNewServiceName(raw string) (string, bool) {
	base := strings.TrimSpace(raw)
	base = strings.TrimSuffix(base, ".service")
	if !validNewServiceRe.MatchString(base) || strings.Contains(base, "..") {
		return "", false
	}
	return base + ".service", true
}

func hasControlNewlines(s string) bool {
	return strings.ContainsAny(s, "\r\n")
}

func buildUnitFileContent(req createServiceRequest, unitName string) string {
	desc := strings.TrimSpace(req.Description)
	if desc == "" {
		desc = strings.TrimSuffix(unitName, ".service") + " service"
	}
	after := strings.TrimSpace(req.After)
	if after == "" {
		after = "network.target"
	}
	restart := strings.TrimSpace(req.Restart)
	if !allowedRestarts[restart] {
		restart = "on-failure"
	}

	var b strings.Builder
	b.WriteString("[Unit]\n")
	b.WriteString("Description=" + desc + "\n")
	b.WriteString("After=" + after + "\n\n")
	b.WriteString("[Service]\n")
	b.WriteString("Type=simple\n")
	if u := strings.TrimSpace(req.User); u != "" {
		b.WriteString("User=" + u + "\n")
	}
	if wd := strings.TrimSpace(req.WorkingDirectory); wd != "" {
		b.WriteString("WorkingDirectory=" + wd + "\n")
	}
	for _, line := range strings.Split(req.Environment, "\n") {
		kv := strings.TrimSpace(strings.TrimSuffix(line, "\r"))
		if kv == "" || !strings.Contains(kv, "=") {
			continue
		}
		escaped := strings.ReplaceAll(kv, `"`, `\"`)
		b.WriteString(`Environment="` + escaped + `"` + "\n")
	}
	b.WriteString("ExecStart=" + strings.TrimSpace(req.ExecStart) + "\n")
	b.WriteString("Restart=" + restart + "\n")
	b.WriteString("RestartSec=3\n\n")
	b.WriteString("[Install]\n")
	b.WriteString("WantedBy=multi-user.target\n")
	return b.String()
}

// HandleCreate writes a new custom systemd unit in /etc/systemd/system and reloads systemd.
func HandleCreate(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}

	var req createServiceRequest
	if err := httputil.DecodeJSON(r, &req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	unitName, ok := normalizeNewServiceName(req.Name)
	if !ok {
		http.Error(w, "invalid service name (use letters, numbers, '.', '_', '-')", http.StatusBadRequest)
		return
	}
	execStart := strings.TrimSpace(req.ExecStart)
	if execStart == "" || hasControlNewlines(execStart) {
		http.Error(w, "ExecStart command is required and must be a single line", http.StatusBadRequest)
		return
	}
	if hasControlNewlines(req.Description) || hasControlNewlines(req.WorkingDirectory) || hasControlNewlines(req.After) {
		http.Error(w, "unit fields must not contain newlines", http.StatusBadRequest)
		return
	}
	if u := strings.TrimSpace(req.User); u != "" && !validUserRe.MatchString(u) {
		http.Error(w, "invalid Linux username", http.StatusBadRequest)
		return
	}

	unitPath := filepath.Join("/etc/systemd/system", unitName)
	for _, existing := range []string{
		unitPath,
		filepath.Join("/lib/systemd/system", unitName),
		filepath.Join("/usr/lib/systemd/system", unitName),
	} {
		if _, err := os.Stat(existing); err == nil {
			http.Error(w, "service "+unitName+" already exists", http.StatusConflict)
			return
		}
	}

	content := buildUnitFileContent(req, unitName)
	if err := os.WriteFile(unitPath, []byte(content), 0644); err != nil {
		http.Error(w, "failed to write unit file: "+err.Error(), http.StatusInternalServerError)
		return
	}

	ctx := r.Context()
	if out, err := cmdexec.CombinedOutput(ctx, 15*time.Second, "systemctl", "daemon-reload"); err != nil {
		http.Error(w, "unit written, but daemon-reload failed: "+strings.TrimSpace(string(out)), http.StatusInternalServerError)
		return
	}

	if req.Autostart {
		if out, err := cmdexec.CombinedOutput(ctx, 15*time.Second, "systemctl", "enable", unitName); err != nil {
			http.Error(w, "created, but failed to enable autostart: "+strings.TrimSpace(string(out)), http.StatusBadRequest)
			return
		}
	}

	if req.StartNow {
		if out, err := cmdexec.CombinedOutput(ctx, 25*time.Second, "systemctl", "start", unitName); err != nil {
			http.Error(w, "created, but failed to start: "+strings.TrimSpace(string(out)), http.StatusBadRequest)
			return
		}
	}

	httputil.WriteJSON(w, http.StatusCreated, map[string]string{
		"status": "created",
		"name":   unitName,
	})
}

func parseUnitFileContent(raw string) createServiceRequest {
	req := createServiceRequest{
		Restart: "on-failure",
		After:   "network.target",
	}
	var envs []string
	for _, line := range strings.Split(raw, "\n") {
		line = strings.TrimSpace(strings.TrimSuffix(line, "\r"))
		if line == "" || strings.HasPrefix(line, "#") || strings.HasPrefix(line, "[") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.TrimSpace(v)
		switch k {
		case "Description":
			req.Description = v
		case "After":
			req.After = v
		case "User":
			req.User = v
		case "WorkingDirectory":
			req.WorkingDirectory = v
		case "ExecStart":
			req.ExecStart = v
		case "Restart":
			if allowedRestarts[v] {
				req.Restart = v
			}
		case "Environment":
			v = strings.TrimPrefix(v, `"`)
			v = strings.TrimSuffix(v, `"`)
			v = strings.ReplaceAll(v, `\"`, `"`)
			envs = append(envs, v)
		}
	}
	req.Environment = strings.Join(envs, "\n")
	return req
}

// HandleGetUnit returns parsed fields for a custom unit in /etc/systemd/system.
func HandleGetUnit(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimSpace(r.URL.Query().Get("name"))
	if !validServiceRe.MatchString(name) || !isCustomServiceUnit(name) {
		http.Error(w, "custom service unit not found", http.StatusNotFound)
		return
	}
	unitPath := filepath.Join("/etc/systemd/system", name)
	data, err := os.ReadFile(unitPath)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	parsed := parseUnitFileContent(string(data))
	parsed.Name = name
	httputil.WriteJSON(w, http.StatusOK, parsed)
}

// HandleUpdate updates an existing custom systemd unit in /etc/systemd/system.
func HandleUpdate(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}
	var req createServiceRequest
	if err := httputil.DecodeJSON(r, &req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	unitName, ok := normalizeNewServiceName(req.Name)
	if !ok || !isCustomServiceUnit(unitName) {
		http.Error(w, "custom service unit not found", http.StatusNotFound)
		return
	}
	execStart := strings.TrimSpace(req.ExecStart)
	if execStart == "" || hasControlNewlines(execStart) {
		http.Error(w, "ExecStart command is required and must be a single line", http.StatusBadRequest)
		return
	}
	if hasControlNewlines(req.Description) || hasControlNewlines(req.WorkingDirectory) || hasControlNewlines(req.After) {
		http.Error(w, "unit fields must not contain newlines", http.StatusBadRequest)
		return
	}
	if u := strings.TrimSpace(req.User); u != "" && !validUserRe.MatchString(u) {
		http.Error(w, "invalid Linux username", http.StatusBadRequest)
		return
	}

	unitPath := filepath.Join("/etc/systemd/system", unitName)
	if err := os.WriteFile(unitPath, []byte(buildUnitFileContent(req, unitName)), 0644); err != nil {
		http.Error(w, "failed to update unit file: "+err.Error(), http.StatusInternalServerError)
		return
	}

	ctx := r.Context()
	if out, err := cmdexec.CombinedOutput(ctx, 15*time.Second, "systemctl", "daemon-reload"); err != nil {
		http.Error(w, "unit updated, but daemon-reload failed: "+strings.TrimSpace(string(out)), http.StatusInternalServerError)
		return
	}
	if req.Autostart {
		_, _ = cmdexec.CombinedOutput(ctx, 15*time.Second, "systemctl", "enable", unitName)
	} else {
		_, _ = cmdexec.CombinedOutput(ctx, 15*time.Second, "systemctl", "disable", unitName)
	}
	if req.StartNow {
		if out, err := cmdexec.CombinedOutput(ctx, 25*time.Second, "systemctl", "restart", unitName); err != nil {
			http.Error(w, "updated, but failed to restart: "+strings.TrimSpace(string(out)), http.StatusBadRequest)
			return
		}
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "updated", "name": unitName})
}

// HandleDelete stops, disables, and removes a custom unit from /etc/systemd/system.
func HandleDelete(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}
	name := strings.TrimSpace(r.URL.Query().Get("name"))
	if !validServiceRe.MatchString(name) || !isCustomServiceUnit(name) {
		http.Error(w, "only custom services in /etc/systemd/system can be deleted", http.StatusBadRequest)
		return
	}

	ctx := r.Context()
	_, _ = cmdexec.CombinedOutput(ctx, 15*time.Second, "systemctl", "stop", name)
	_, _ = cmdexec.CombinedOutput(ctx, 15*time.Second, "systemctl", "disable", name)

	unitPath := filepath.Join("/etc/systemd/system", name)
	if err := os.Remove(unitPath); err != nil {
		http.Error(w, "failed to remove unit file: "+err.Error(), http.StatusInternalServerError)
		return
	}
	_, _ = cmdexec.CombinedOutput(ctx, 15*time.Second, "systemctl", "daemon-reload")
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

// HandleValidate checks service name availability, working directory existence, and executable permissions.
func HandleValidate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name             string `json:"name"`
		WorkingDirectory string `json:"working_directory"`
		ExecStart        string `json:"exec_start"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	nameExists := false
	if unitName, ok := normalizeNewServiceName(req.Name); ok {
		for _, p := range []string{
			filepath.Join("/etc/systemd/system", unitName),
			filepath.Join("/lib/systemd/system", unitName),
			filepath.Join("/usr/lib/systemd/system", unitName),
		} {
			if _, err := os.Stat(p); err == nil {
				nameExists = true
				break
			}
		}
	}

	wd := strings.TrimSpace(req.WorkingDirectory)
	dirExists := true
	if wd != "" {
		info, err := os.Stat(wd)
		dirExists = err == nil && info.IsDir()
	}

	execValid := true
	execMsg := ""
	execStr := strings.TrimSpace(req.ExecStart)
	if execStr != "" {
		bin := firstCommandToken(execStr)
		resolved := bin
		if !filepath.IsAbs(bin) {
			if p, err := exec.LookPath(bin); err == nil {
				resolved = p
			} else if wd != "" {
				candidate := filepath.Join(wd, bin)
				if _, err := os.Stat(candidate); err == nil {
					resolved = candidate
				}
			}
		}
		info, err := os.Stat(resolved)
		if err != nil {
			execValid = false
			execMsg = "Executable not found: " + bin
		} else if info.IsDir() {
			execValid = false
			execMsg = "Command points to a directory, not an executable"
		} else if info.Mode().Perm()&0o111 == 0 {
			execValid = false
			execMsg = "File is not executable (+x missing): " + resolved
		}
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"name_exists":  nameExists,
		"dir_exists":   dirExists,
		"exec_valid":   execValid,
		"exec_message": execMsg,
	})
}

func firstCommandToken(cmd string) string {
	cmd = strings.TrimSpace(cmd)
	if strings.HasPrefix(cmd, `"`) {
		if end := strings.Index(cmd[1:], `"`); end >= 0 {
			return cmd[1 : 1+end]
		}
	}
	fields := strings.Fields(cmd)
	if len(fields) == 0 {
		return ""
	}
	return fields[0]
}
