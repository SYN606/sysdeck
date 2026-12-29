package logs

import (
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/cmdexec"
	"github.com/user/sysdeck/internal/files"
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

// HandleScanDir lists readable log/text files inside a custom watched directory.
func HandleScanDir(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	reqPath := strings.TrimSpace(r.URL.Query().Get("path"))
	if reqPath == "" || !filepath.IsAbs(reqPath) {
		http.Error(w, "absolute folder path is required", http.StatusBadRequest)
		return
	}
	cleanDir := filepath.Clean(reqPath)
	if err := files.EnsureReadAllowed(user, cleanDir); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

	entries, err := os.ReadDir(cleanDir)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	type dirLogFile struct {
		Name    string `json:"name"`
		Path    string `json:"path"`
		Size    int64  `json:"size"`
		ModTime int64  `json:"mod_time"`
	}

	var list []dirLogFile
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		lower := strings.ToLower(e.Name())
		if strings.HasSuffix(lower, ".gz") || strings.HasSuffix(lower, ".xz") ||
			strings.HasSuffix(lower, ".bz2") || strings.HasSuffix(lower, ".zip") {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		fullPath := filepath.Join(cleanDir, e.Name())
		if files.EnsureReadAllowed(user, fullPath) != nil {
			continue
		}
		list = append(list, dirLogFile{
			Name:    e.Name(),
			Path:    fullPath,
			Size:    info.Size(),
			ModTime: info.ModTime().Unix(),
		})
	}

	sort.Slice(list, func(i, j int) bool {
		return list[i].ModTime > list[j].ModTime
	})
	if list == nil {
		list = []dirLogFile{}
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"path":  cleanDir,
		"files": list,
	})
}

// HandleLogs fetches filtered system logs from journalctl, dmesg, auth logs, or /var/log files.
func HandleLogs(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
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
	case "watch":
		cleanDir := filepath.Clean(strings.TrimSpace(q.Get("dir")))
		cleanFile := filepath.Clean(filePath)
		if !filepath.IsAbs(cleanDir) || !filepath.IsAbs(cleanFile) || !isFileInsideDir(cleanDir, cleanFile) {
			http.Error(w, "invalid watched log path", http.StatusBadRequest)
			return
		}
		if err := files.EnsureReadAllowed(user, cleanFile); err != nil {
			http.Error(w, err.Error(), http.StatusForbidden)
			return
		}
		lines = readTailFile(cleanFile, limit)
		usedSource = cleanFile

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

func isFileInsideDir(dirPath, filePath string) bool {
	rel, err := filepath.Rel(dirPath, filePath)
	if err != nil {
		return false
	}
	return rel != "." && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

const maxTailReadBytes int64 = 2 << 20 // 2 MB cap per log read

func readTailFile(path string, limit int) []string {
	f, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer f.Close()

	if info, err := f.Stat(); err == nil && info.Size() > maxTailReadBytes {
		_, _ = f.Seek(-maxTailReadBytes, io.SeekEnd)
	}
	data, err := io.ReadAll(io.LimitReader(f, maxTailReadBytes))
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
