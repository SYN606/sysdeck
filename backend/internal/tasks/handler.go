package tasks

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/cmdexec"
	"github.com/user/sysdeck/internal/httputil"
)

type TimerItem struct {
	Unit      string `json:"unit"`
	Activates string `json:"activates"`
	Next      string `json:"next"`
	Left      string `json:"left"`
	Last      string `json:"last"`
	Passed    string `json:"passed"`
	Enabled   string `json:"enabled"`
}

type CronJob struct {
	ID       string `json:"id"`
	Schedule string `json:"schedule"`
	Command  string `json:"command"`
	Source   string `json:"source"`
	Editable bool   `json:"editable"`
	RawLine  string `json:"raw_line"`
}

var (
	validTimerRe = regexp.MustCompile(`^[a-zA-Z0-9@_.-]+\.timer$`)
	cronSchedRe  = regexp.MustCompile(`^(@(reboot|yearly|annually|monthly|weekly|daily|hourly)|(\S+\s+){4}\S+)$`)
)

func formatMicros(v any) string {
	f, ok := v.(float64)
	if !ok || f <= 0 {
		return "—"
	}
	t := time.UnixMicro(int64(f))
	return t.Format("2006-01-02 15:04:05")
}

// HandleList returns systemd timers and user/system cron jobs.
func HandleList(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, _ := auth.UserFromContext(ctx)

	timers := []TimerItem{}
	enabledMap := make(map[string]string)
	if unitOut, err := cmdexec.Output(ctx, 5*time.Second, "systemctl", "list-unit-files", "--type=timer", "--no-pager", "--no-legend"); err == nil {
		for _, line := range strings.Split(string(unitOut), "\n") {
			fields := strings.Fields(line)
			if len(fields) >= 2 {
				enabledMap[fields[0]] = fields[1]
			}
		}
	}

	if out, err := cmdexec.Output(ctx, 6*time.Second, "systemctl", "list-timers", "--all", "--no-pager", "--output=json"); err == nil {
		var raw []map[string]any
		if json.Unmarshal(out, &raw) == nil {
			for _, item := range raw {
				unit, _ := item["unit"].(string)
				if unit == "" {
					continue
				}
				activates, _ := item["activates"].(string)
				timers = append(timers, TimerItem{
					Unit:      unit,
					Activates: activates,
					Next:      formatMicros(item["next"]),
					Last:      formatMicros(item["last"]),
					Enabled:   enabledMap[unit],
				})
			}
		}
	}

	crons := []CronJob{}
	if out, err := cmdexec.Output(ctx, 4*time.Second, "crontab", "-u", user.Username, "-l"); err == nil {
		for idx, line := range strings.Split(string(out), "\n") {
			trimmed := strings.TrimSpace(line)
			if trimmed == "" || strings.HasPrefix(trimmed, "#") || isEnvAssignment(trimmed) {
				continue
			}
			sched, cmd, ok := splitCronLine(trimmed)
			if !ok {
				continue
			}
			crons = append(crons, CronJob{
				ID:       "user-" + strconv.Itoa(idx) + "-" + trimmed,
				Schedule: sched,
				Command:  cmd,
				Source:   "crontab (" + user.Username + ")",
				Editable: true,
				RawLine:  trimmed,
			})
		}
	}

	if entries, err := os.ReadDir("/etc/cron.d"); err == nil {
		for _, e := range entries {
			if e.IsDir() || strings.HasPrefix(e.Name(), ".") {
				continue
			}
			data, err := os.ReadFile(filepath.Join("/etc/cron.d", e.Name()))
			if err != nil {
				continue
			}
			for _, line := range strings.Split(string(data), "\n") {
				trimmed := strings.TrimSpace(line)
				if trimmed == "" || strings.HasPrefix(trimmed, "#") || isEnvAssignment(trimmed) {
					continue
				}
				sched, cmd, ok := splitCronLine(trimmed)
				if !ok {
					continue
				}
				crons = append(crons, CronJob{
					ID:       e.Name() + ":" + trimmed,
					Schedule: sched,
					Command:  cmd,
					Source:   "/etc/cron.d/" + e.Name(),
					Editable: false,
					RawLine:  trimmed,
				})
			}
		}
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"timers": timers,
		"crons":  crons,
	})
}

func isEnvAssignment(line string) bool {
	eq := strings.IndexByte(line, '=')
	sp := strings.IndexAny(line, " \t")
	return eq > 0 && (sp < 0 || eq < sp)
}

func splitCronLine(line string) (string, string, bool) {
	fields := strings.Fields(line)
	if len(fields) < 2 {
		return "", "", false
	}
	if strings.HasPrefix(fields[0], "@") {
		return fields[0], strings.Join(fields[1:], " "), true
	}
	if len(fields) < 6 {
		return "", "", false
	}
	return strings.Join(fields[:5], " "), strings.Join(fields[5:], " "), true
}

// HandleTimerAction runs start/stop/enable/disable on a systemd timer unit (Admin required).
func HandleTimerAction(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, false); !ok {
		return
	}
	var req struct {
		Unit   string `json:"unit"`
		Action string `json:"action"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	unit := strings.TrimSpace(req.Unit)
	action := strings.TrimSpace(req.Action)
	if !validTimerRe.MatchString(unit) {
		http.Error(w, "invalid timer unit name", http.StatusBadRequest)
		return
	}
	switch action {
	case "start", "stop", "enable", "disable":
	default:
		http.Error(w, "unsupported timer action", http.StatusBadRequest)
		return
	}

	if out, err := cmdexec.CombinedOutput(r.Context(), 15*time.Second, "systemctl", action, unit); err != nil {
		http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// HandleCronCreate appends a cron job to the current user's crontab.
func HandleCronCreate(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	var req struct {
		Schedule string `json:"schedule"`
		Command  string `json:"command"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	sched := strings.TrimSpace(req.Schedule)
	cmd := strings.TrimSpace(req.Command)
	if !cronSchedRe.MatchString(sched) || strings.ContainsAny(sched, "\r\n") {
		http.Error(w, "invalid cron schedule (use 5 fields or @daily/@hourly/@reboot)", http.StatusBadRequest)
		return
	}
	if cmd == "" || strings.ContainsAny(cmd, "\r\n") {
		http.Error(w, "command must be a non-empty single line", http.StatusBadRequest)
		return
	}

	existing := ""
	if out, err := cmdexec.Output(r.Context(), 4*time.Second, "crontab", "-u", user.Username, "-l"); err == nil {
		existing = strings.TrimRight(string(out), "\r\n")
	}
	newLine := sched + " " + cmd
	updated := newLine + "\n"
	if existing != "" {
		updated = existing + "\n" + newLine + "\n"
	}

	if out, err := cmdexec.CombinedOutputWithStdin(r.Context(), 5*time.Second, updated, "crontab", "-u", user.Username, "-"); err != nil {
		http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}
	httputil.WriteJSON(w, http.StatusCreated, map[string]string{"status": "created"})
}

// HandleCronDelete removes an exact matching line from the current user's crontab.
func HandleCronDelete(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	var req struct {
		RawLine string `json:"raw_line"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil || strings.TrimSpace(req.RawLine) == "" {
		http.Error(w, "raw_line is required", http.StatusBadRequest)
		return
	}
	target := strings.TrimSpace(req.RawLine)

	out, err := cmdexec.Output(r.Context(), 4*time.Second, "crontab", "-u", user.Username, "-l")
	if err != nil {
		http.Error(w, "no user crontab found", http.StatusNotFound)
		return
	}

	var kept []string
	removed := false
	for _, line := range strings.Split(string(out), "\n") {
		if !removed && strings.TrimSpace(line) == target {
			removed = true
			continue
		}
		if strings.TrimSpace(line) != "" {
			kept = append(kept, strings.TrimRight(line, "\r"))
		}
	}
	if !removed {
		http.Error(w, "cron entry not found", http.StatusNotFound)
		return
	}

	payload := strings.Join(kept, "\n")
	if payload != "" {
		payload += "\n"
	}
	if out, err := cmdexec.CombinedOutputWithStdin(r.Context(), 5*time.Second, payload, "crontab", "-u", user.Username, "-"); err != nil {
		http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}
