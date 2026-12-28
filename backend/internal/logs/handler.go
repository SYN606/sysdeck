package logs

import (
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/cmdexec"
	"github.com/user/sysdeck/internal/httputil"
)

var (
	validUnitRe = regexp.MustCompile(`^[a-zA-Z0-9_.@-]{1,128}$`)
	sinceMap    = map[string]string{
		"15m": "15 minutes ago",
		"1h":  "1 hour ago",
		"6h":  "6 hours ago",
		"24h": "24 hours ago",
		"7d":  "7 days ago",
	}
	priorityMap = map[string]string{
		"err":     "3",
		"warning": "4",
		"notice":  "5",
		"info":    "6",
	}
	knownVarLogs = []string{
		"/var/log/syslog",
		"/var/log/messages",
		"/var/log/auth.log",
		"/var/log/secure",
		"/var/log/kern.log",
		"/var/log/dpkg.log",
		"/var/log/apt/history.log",
		"/var/log/dnf.log",
		"/var/log/pacman.log",
		"/var/log/boot.log",
	}
)

// HandleSources lists available log backends and readable /var/log files on the host.
func HandleSources(w http.ResponseWriter, r *http.Request) {
	_, jErr := exec.LookPath("journalctl")
	hasJournal := jErr == nil

	var files []string
	for _, p := range knownVarLogs {
		if info, err := os.Stat(p); err == nil && !info.IsDir() {
			files = append(files, p)
		}
	}
	if files == nil {
		files = []string{}
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"journald": hasJournal,
		"files":    files,
	})
}

// HandleLogs fetches filtered system logs from journalctl, dmesg, auth logs, or /var/log files.
func HandleLogs(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	source := strings.TrimSpace(q.Get("source"))
	if source == "" {
		source = "journal"
	}
	priority := strings.TrimSpace(q.Get("priority"))
	since := strings.TrimSpace(q.Get("since"))
	unit := strings.TrimSpace(q.Get("unit"))
	filePath := strings.TrimSpace(q.Get("file"))
	search := strings.ToLower(strings.TrimSpace(q.Get("q")))

	limit := 250
	if n, err := strconv.Atoi(q.Get("lines")); err == nil && n >= 50 && n <= 2000 {
		limit = n
	}

	ctx := r.Context()
	var lines []string
	usedSource := source

	switch source {
	case "file":
		clean, ok := sanitizeVarLogFile(filePath)
		if !ok {
			http.Error(w, "invalid or unsupported log file path", http.StatusBadRequest)
			return
		}
		lines = readTailFile(clean, limit)
		usedSource = clean

	case "kernel":
		if _, err := exec.LookPath("journalctl"); err == nil {
			args := buildJournalArgs("kernel", priority, since, "", limit)
			if out, err := cmdexec.Output(ctx, 8*time.Second, "journalctl", args...); err == nil {
				lines = splitNonEmptyLines(string(out))
				usedSource = "journalctl -k"
			}
		}
		if len(lines) == 0 {
			if out, err := cmdexec.Output(ctx, 6*time.Second, "dmesg", "-T"); err == nil {
				lines = tailSlice(splitNonEmptyLines(string(out)), limit)
				usedSource = "dmesg"
			}
		}

	case "auth":
		if os.Geteuid() == 0 {
			if _, ok := auth.RequireAdmin(w, r, false); !ok {
				return
			}
		}
		if _, err := exec.LookPath("journalctl"); err == nil {
			args := []string{"--no-pager", "-o", "short-iso", "-n", strconv.Itoa(limit), "-t", "sshd", "-t", "sudo", "-t", "su", "-t", "systemd-logind", "-t", "polkitd"}
			if s, ok := sinceMap[since]; ok {
				args = append(args, "--since", s)
			}
			if p, ok := priorityMap[priority]; ok {
				args = append(args, "-p", p)
			}
			if out, err := cmdexec.Output(ctx, 8*time.Second, "journalctl", args...); err == nil {
				lines = splitNonEmptyLines(string(out))
				usedSource = "journalctl (auth)"
			}
		}
		if len(lines) == 0 {
			for _, candidate := range []string{"/var/log/auth.log", "/var/log/secure"} {
				if l := readTailFile(candidate, limit); len(l) > 0 {
					lines = l
					usedSource = candidate
					break
				}
			}
		}

	default: // "journal"
		if _, err := exec.LookPath("journalctl"); err == nil {
			if unit != "" && !validUnitRe.MatchString(unit) {
				http.Error(w, "invalid unit name", http.StatusBadRequest)
				return
			}
			args := buildJournalArgs("journal", priority, since, unit, limit)
			if out, err := cmdexec.Output(ctx, 8*time.Second, "journalctl", args...); err == nil {
				lines = splitNonEmptyLines(string(out))
				usedSource = "journalctl"
			}
		}
		if len(lines) == 0 {
			for _, candidate := range []string{"/var/log/syslog", "/var/log/messages"} {
				if l := readTailFile(candidate, limit); len(l) > 0 {
					lines = l
					usedSource = candidate
					break
				}
			}
		}
	}

	if search != "" && len(lines) > 0 {
		filtered := make([]string, 0, len(lines))
		for _, line := range lines {
			if strings.Contains(strings.ToLower(line), search) {
				filtered = append(filtered, line)
			}
		}
		lines = filtered
	}

	if lines == nil {
		lines = []string{}
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"source": usedSource,
		"lines":  lines,
		"count":  len(lines),
	})
}

func buildJournalArgs(mode, priority, since, unit string, limit int) []string {
	args := []string{"--no-pager", "-o", "short-iso", "-n", strconv.Itoa(limit)}
	if mode == "kernel" {
		args = append(args, "-k")
	}
	if p, ok := priorityMap[priority]; ok {
		args = append(args, "-p", p)
	}
	if s, ok := sinceMap[since]; ok {
		args = append(args, "--since", s)
	}
	if unit != "" {
		args = append(args, "-u", unit)
	}
	return args
}

func sanitizeVarLogFile(raw string) (string, bool) {
	if raw == "" {
		return "", false
	}
	clean := filepath.Clean(raw)
	if !strings.HasPrefix(clean, "/var/log/") {
		return "", false
	}
	for _, allowed := range knownVarLogs {
		if clean == allowed {
			return clean, true
		}
	}
	return "", false
}

func readTailFile(path string, limit int) []string {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	return tailSlice(splitNonEmptyLines(string(data)), limit)
}

func splitNonEmptyLines(raw string) []string {
	var out []string
	for _, line := range strings.Split(raw, "\n") {
		trimmed := strings.TrimRight(line, "\r")
		if trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

func tailSlice(lines []string, limit int) []string {
	if len(lines) <= limit {
		return lines
	}
	return lines[len(lines)-limit:]
}
