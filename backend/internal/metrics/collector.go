package metrics

import (
	"bufio"
	"context"
	"net/http"
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/cmdexec"
	"github.com/user/sysdeck/internal/httputil"
)

// Snapshot represents host telemetry and system status.
type Snapshot struct {
	Hostname     string  `json:"hostname"`
	OS           string  `json:"os"`
	OSID         string  `json:"os_id"`
	OSIDLike     string  `json:"os_id_like"`
	Arch         string  `json:"arch"`
	Distribution string  `json:"distribution"`
	Kernel       string  `json:"kernel"`
	LastUpdate   string  `json:"last_update"`
	LastLogin    string  `json:"last_login"`
	NumCPU       int     `json:"num_cpu"`
	CPUPercent   float64 `json:"cpu_percent"`
	Load1        string  `json:"load_1"`
	Load5        string  `json:"load_5"`
	Load15       string  `json:"load_15"`
	UptimeSec    float64 `json:"uptime_sec"`
	MemTotalKB   uint64  `json:"mem_total_kb"`
	MemAvailKB   uint64  `json:"mem_avail_kb"`
	DiskTotalGB  float64 `json:"disk_total_gb"`
	DiskUsedGB   float64 `json:"disk_used_gb"`
}

var (
	cpuMu       sync.Mutex
	prevTotal   uint64
	prevIdle    uint64
	hasPrevCPU  bool
)

// HandleSnapshot returns a JSON snapshot of host metrics.
func HandleSnapshot(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	hostname, _ := os.Hostname()
	distro, osID, osIDLike := ReadDistroInfo()

	snap := Snapshot{
		Hostname:     hostname,
		OS:           runtime.GOOS,
		OSID:         osID,
		OSIDLike:     osIDLike,
		Arch:         runtime.GOARCH,
		Distribution: distro,
		Kernel:       readKernel(r.Context()),
		LastUpdate:   readLastUpdate(),
		LastLogin:    readLastLogin(r.Context(), user.Username),
		NumCPU:       runtime.NumCPU(),
		CPUPercent:   readCPUPercent(),
	}

	snap.Load1, snap.Load5, snap.Load15 = readLoadAvg()

	if data, err := os.ReadFile("/proc/uptime"); err == nil {
		fields := strings.Fields(string(data))
		if len(fields) > 0 {
			snap.UptimeSec, _ = strconv.ParseFloat(fields[0], 64)
		}
	}

	if data, err := os.ReadFile("/proc/meminfo"); err == nil {
		for _, line := range strings.Split(string(data), "\n") {
			fields := strings.Fields(line)
			if len(fields) < 2 {
				continue
			}
			val, _ := strconv.ParseUint(fields[1], 10, 64)
			switch fields[0] {
			case "MemTotal:":
				snap.MemTotalKB = val
			case "MemAvailable:":
				snap.MemAvailKB = val
			}
		}
	}

	var st syscall.Statfs_t
	if err := syscall.Statfs("/", &st); err == nil {
		total := float64(st.Blocks) * float64(st.Bsize)
		avail := float64(st.Bavail) * float64(st.Bsize)
		used := total - avail
		snap.DiskTotalGB = total / (1024 * 1024 * 1024)
		snap.DiskUsedGB = used / (1024 * 1024 * 1024)
	}

	httputil.WriteJSON(w, http.StatusOK, snap)
}

// HandleLogs returns recent system logs from journalctl, syslog, or dmesg.
func HandleLogs(w http.ResponseWriter, r *http.Request) {
	lines := []string{}
	source := "journald"

	if out, err := cmdexec.Output(r.Context(), 10*time.Second, "journalctl", "-n", "40", "--no-pager", "-o", "short-iso"); err == nil && len(out) > 0 {
		lines = splitNonEmpty(string(out))
	} else if data, err := os.ReadFile("/var/log/syslog"); err == nil {
		source = "/var/log/syslog"
		all := splitNonEmpty(string(data))
		if len(all) > 40 {
			all = all[len(all)-40:]
		}
		lines = all
	} else if out, err := cmdexec.Output(r.Context(), 10*time.Second, "dmesg", "-T", "--color=never"); err == nil {
		source = "dmesg"
		all := splitNonEmpty(string(out))
		if len(all) > 40 {
			all = all[len(all)-40:]
		}
		lines = all
	} else {
		source = "unavailable"
		lines = []string{"No system log source available (journald/syslog/dmesg)."}
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"source": source,
		"lines":  lines,
	})
}

func splitNonEmpty(s string) []string {
	var out []string
	for _, l := range strings.Split(s, "\n") {
		if t := strings.TrimSpace(l); t != "" {
			out = append(out, t)
		}
	}
	return out
}

func readCPUPercent() float64 {
	data, err := os.ReadFile("/proc/stat")
	if err != nil {
		return 0
	}
	firstLine, _, _ := strings.Cut(string(data), "\n")
	fields := strings.Fields(firstLine)
	if len(fields) < 5 || fields[0] != "cpu" {
		return 0
	}

	var total, idle uint64
	for i := 1; i < len(fields); i++ {
		v, _ := strconv.ParseUint(fields[i], 10, 64)
		total += v
		if i == 4 || i == 5 { // idle + iowait
			idle += v
		}
	}

	cpuMu.Lock()
	defer cpuMu.Unlock()

	if !hasPrevCPU {
		prevTotal = total
		prevIdle = idle
		hasPrevCPU = true
		return 0
	}

	dTotal := total - prevTotal
	dIdle := idle - prevIdle
	prevTotal = total
	prevIdle = idle

	if dTotal == 0 {
		return 0
	}
	pct := (float64(dTotal-dIdle) / float64(dTotal)) * 100
	if pct < 0 {
		return 0
	}
	if pct > 100 {
		return 100
	}
	return pct
}

func readLoadAvg() (string, string, string) {
	data, err := os.ReadFile("/proc/loadavg")
	if err != nil {
		return "0.00", "0.00", "0.00"
	}
	f := strings.Fields(string(data))
	if len(f) < 3 {
		return "0.00", "0.00", "0.00"
	}
	return f[0], f[1], f[2]
}

// ReadDistro returns the Linux distribution name from /etc/os-release.
func ReadDistro() string {
	d, _, _ := ReadDistroInfo()
	return d
}

// ReadDistroInfo returns pretty name, ID, and ID_LIKE from /etc/os-release.
func ReadDistroInfo() (string, string, string) {
	f, err := os.Open("/etc/os-release")
	if err != nil {
		return runtime.GOOS, runtime.GOOS, ""
	}
	defer f.Close()

	var pretty, name, version, id, idLike string
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := scanner.Text()
		if val, ok := strings.CutPrefix(line, "PRETTY_NAME="); ok {
			pretty = strings.Trim(val, `"`)
		} else if val, ok := strings.CutPrefix(line, "NAME="); ok {
			name = strings.Trim(val, `"`)
		} else if val, ok := strings.CutPrefix(line, "VERSION_ID="); ok {
			version = strings.Trim(val, `"`)
		} else if val, ok := strings.CutPrefix(line, "ID="); ok {
			id = strings.ToLower(strings.Trim(val, `"`))
		} else if val, ok := strings.CutPrefix(line, "ID_LIKE="); ok {
			idLike = strings.ToLower(strings.Trim(val, `"`))
		}
	}
	if pretty != "" {
		return pretty, id, idLike
	}
	if name != "" {
		return strings.TrimSpace(name + " " + version), id, idLike
	}
	return runtime.GOOS, id, idLike
}

func readKernel(ctx context.Context) string {
	if out, err := cmdexec.Output(ctx, 5*time.Second, "uname", "-r"); err == nil {
		return strings.TrimSpace(string(out))
	}
	return "—"
}

func readLastUpdate() string {
	candidates := []string{
		"/var/lib/apt/periodic/update-success-stamp",
		"/var/log/apt/history.log",
		"/var/log/dpkg.log",
		"/var/cache/apt/pkgcache.bin",
	}
	for _, p := range candidates {
		if info, err := os.Stat(p); err == nil {
			return info.ModTime().Format("2006-01-02 15:04")
		}
	}
	return "Unknown"
}

func readLastLogin(ctx context.Context, username string) string {
	if username == "" {
		return "No prior record"
	}

	// 1. Standard wtmp `last`
	if out, err := cmdexec.Output(ctx, 5*time.Second, "last", "-n", "2", "-F", username); err == nil {
		for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
			line = strings.TrimSpace(line)
			if line == "" || strings.HasPrefix(line, "wtmp begins") {
				continue
			}
			fields := strings.Fields(line)
			if len(fields) >= 6 {
				return strings.Join(fields[1:min(len(fields), 8)], " ")
			}
			return line
		}
	}

	// 2. Modern `lastlog2` (Ubuntu 24.04+ / 26.04)
	if out, err := cmdexec.Output(ctx, 5*time.Second, "lastlog2", "-u", username); err == nil {
		lines := splitNonEmpty(string(out))
		if len(lines) >= 2 && !strings.Contains(lines[1], "Never logged in") {
			fields := strings.Fields(lines[1])
			if len(fields) >= 4 {
				return strings.Join(fields[1:min(len(fields), 6)], " ")
			}
		}
	}

	// 3. `who` active/recent terminal login (works in WSL2 minimal images)
	if out, err := cmdexec.Output(ctx, 5*time.Second, "who"); err == nil {
		for _, line := range splitNonEmpty(string(out)) {
			fields := strings.Fields(line)
			if len(fields) >= 4 && fields[0] == username {
				return fields[2] + " " + fields[3] + " (" + fields[1] + ")"
			}
		}
	}

	// 4. Fallback to stat on user's shell history or home dir mtime
	if data, err := os.ReadFile("/tmp/sysdeck_last_login_" + username); err == nil {
		if t := strings.TrimSpace(string(data)); t != "" {
			return t
		}
	}

	return "No prior record"
}
