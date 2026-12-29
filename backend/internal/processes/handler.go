package processes

import (
	"bufio"
	"net/http"
	"os"
	"os/user"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/httputil"
)

type CoreCPU struct {
	ID      string  `json:"id"`
	Percent float64 `json:"percent"`
}

type ProcessInfo struct {
	PID     int     `json:"pid"`
	PPID    int     `json:"ppid"`
	User    string  `json:"user"`
	State   string  `json:"state"`
	Threads int     `json:"threads"`
	CPUPct  float64 `json:"cpu_pct"`
	MemPct  float64 `json:"mem_pct"`
	RSSKB   uint64  `json:"rss_kb"`
	Name    string  `json:"name"`
	Command string  `json:"command"`
}

type Snapshot struct {
	CPUPercent    float64       `json:"cpu_percent"`
	Cores         []CoreCPU     `json:"cores"`
	MemTotalKB    uint64        `json:"mem_total_kb"`
	MemUsedKB     uint64        `json:"mem_used_kb"`
	MemCachedKB   uint64        `json:"mem_cached_kb"`
	SwapTotalKB   uint64        `json:"swap_total_kb"`
	SwapUsedKB    uint64        `json:"swap_used_kb"`
	DiskReadBps   float64       `json:"disk_read_bps"`
	DiskWriteBps  float64       `json:"disk_write_bps"`
	ProcessCount  int           `json:"process_count"`
	Processes     []ProcessInfo `json:"processes"`
	TimestampMs   int64         `json:"timestamp_ms"`
}

type cpuTick struct {
	total uint64
	idle  uint64
}

var (
	stateMu       sync.Mutex
	prevCores     = make(map[string]cpuTick)
	prevTotalCPU  cpuTick
	prevProcTicks = make(map[int]uint64)
	prevDiskRead  uint64
	prevDiskWrite uint64
	prevSampleAt  time.Time
	uidCache      = make(map[string]string)
	uidCacheMu    sync.RWMutex
)

func resolveUID(uid string) string {
	uidCacheMu.RLock()
	if name, ok := uidCache[uid]; ok {
		uidCacheMu.RUnlock()
		return name
	}
	uidCacheMu.RUnlock()

	name := uid
	if u, err := user.LookupId(uid); err == nil && u.Username != "" {
		name = u.Username
	}
	uidCacheMu.Lock()
	uidCache[uid] = name
	uidCacheMu.Unlock()
	return name
}

func readProcCPUs() (cpuTick, map[string]cpuTick) {
	var total cpuTick
	cores := make(map[string]cpuTick)
	f, err := os.Open("/proc/stat")
	if err != nil {
		return total, cores
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := scanner.Text()
		if !strings.HasPrefix(line, "cpu") {
			break
		}
		fields := strings.Fields(line)
		if len(fields) < 5 {
			continue
		}
		var sum, idle uint64
		for i, raw := range fields[1:] {
			v, _ := strconv.ParseUint(raw, 10, 64)
			sum += v
			if i == 3 || i == 4 { // idle + iowait
				idle += v
			}
		}
		tick := cpuTick{total: sum, idle: idle}
		if fields[0] == "cpu" {
			total = tick
		} else {
			cores[fields[0]] = tick
		}
	}
	return total, cores
}

func readMemInfo() (total, avail, cached, swapTotal, swapFree uint64) {
	f, err := os.Open("/proc/meminfo")
	if err != nil {
		return
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 2 {
			continue
		}
		val, _ := strconv.ParseUint(fields[1], 10, 64)
		switch fields[0] {
		case "MemTotal:":
			total = val
		case "MemAvailable:":
			avail = val
		case "Cached:":
			cached = val
		case "SwapTotal:":
			swapTotal = val
		case "SwapFree:":
			swapFree = val
		}
	}
	return
}

func isPhysicalDisk(name string) bool {
	for _, prefix := range []string{"sd", "nvme", "vd", "hd", "xvd", "mmcblk"} {
		if strings.HasPrefix(name, prefix) {
			// Skip partitions like sda1 or nvme0n1p1
			if strings.HasPrefix(name, "nvme") || strings.HasPrefix(name, "mmcblk") {
				return !strings.Contains(name, "p")
			}
			last := name[len(name)-1]
			return last < '0' || last > '9'
		}
	}
	return false
}

func readDiskSectors() (readBytes, writeBytes uint64) {
	f, err := os.Open("/proc/diskstats")
	if err != nil {
		return
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 10 {
			continue
		}
		if !isPhysicalDisk(fields[2]) {
			continue
		}
		rSec, _ := strconv.ParseUint(fields[5], 10, 64)
		wSec, _ := strconv.ParseUint(fields[9], 10, 64)
		readBytes += rSec * 512
		writeBytes += wSec * 512
	}
	return
}

func parseProcEntry(pid int, memTotalKB uint64) (ProcessInfo, uint64, bool) {
	base := filepath.Join("/proc", strconv.Itoa(pid))
	statBytes, err := os.ReadFile(filepath.Join(base, "stat"))
	if err != nil {
		return ProcessInfo{}, 0, false
	}
	raw := string(statBytes)
	lp := strings.IndexByte(raw, '(')
	rp := strings.LastIndexByte(raw, ')')
	if lp < 0 || rp <= lp || rp+2 >= len(raw) {
		return ProcessInfo{}, 0, false
	}

	comm := raw[lp+1 : rp]
	rest := strings.Fields(raw[rp+2:])
	// rest[0]=state, rest[1]=ppid, rest[11]=utime, rest[12]=stime, rest[17]=num_threads, rest[21]=rss_pages
	if len(rest) < 22 {
		return ProcessInfo{}, 0, false
	}

	ppid, _ := strconv.Atoi(rest[1])
	utime, _ := strconv.ParseUint(rest[11], 10, 64)
	stime, _ := strconv.ParseUint(rest[12], 10, 64)
	threads, _ := strconv.Atoi(rest[17])
	rssPages, _ := strconv.ParseUint(rest[21], 10, 64)
	rssKB := rssPages * uint64(os.Getpagesize()/1024)

	var memPct float64
	if memTotalKB > 0 {
		memPct = float64(rssKB) / float64(memTotalKB) * 100
	}

	uidStr := "0"
	if statusBytes, err := os.ReadFile(filepath.Join(base, "status")); err == nil {
		for _, line := range strings.Split(string(statusBytes), "\n") {
			if strings.HasPrefix(line, "Uid:") {
				fields := strings.Fields(line)
				if len(fields) >= 2 {
					uidStr = fields[1]
				}
				break
			}
		}
	}

	cmd := comm
	if cmdBytes, err := os.ReadFile(filepath.Join(base, "cmdline")); err == nil && len(cmdBytes) > 0 {
		parts := strings.Split(strings.TrimRight(string(cmdBytes), "\x00"), "\x00")
		joined := strings.TrimSpace(strings.Join(parts, " "))
		if joined != "" {
			if len(joined) > 180 {
				joined = joined[:180] + "..."
			}
			cmd = joined
		}
	}

	return ProcessInfo{
		PID:     pid,
		PPID:    ppid,
		User:    resolveUID(uidStr),
		State:   rest[0],
		Threads: threads,
		MemPct:  memPct,
		RSSKB:   rssKB,
		Name:    comm,
		Command: cmd,
	}, utime + stime, true
}

// HandleSnapshot returns live per-core CPU, memory, swap, disk I/O, and process list from /proc.
func HandleSnapshot(w http.ResponseWriter, r *http.Request) {
	now := time.Now()
	memTotal, memAvail, memCached, swapTotal, swapFree := readMemInfo()
	memUsed := uint64(0)
	if memTotal >= memAvail {
		memUsed = memTotal - memAvail
	}
	swapUsed := uint64(0)
	if swapTotal >= swapFree {
		swapUsed = swapTotal - swapFree
	}

	curTotalCPU, curCores := readProcCPUs()
	curDiskR, curDiskW := readDiskSectors()

	entries, _ := os.ReadDir("/proc")
	procs := make([]ProcessInfo, 0, 160)
	curProcTicks := make(map[int]uint64, 160)

	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		pid, err := strconv.Atoi(e.Name())
		if err != nil || pid <= 0 {
			continue
		}
		p, ticks, ok := parseProcEntry(pid, memTotal)
		if !ok {
			continue
		}
		curProcTicks[pid] = ticks
		procs = append(procs, p)
	}

	stateMu.Lock()
	var totalCPUPct float64
	var coreList []CoreCPU
	var diskReadBps, diskWriteBps float64

	totalDelta := curTotalCPU.total - prevTotalCPU.total
	if !prevSampleAt.IsZero() && totalDelta > 0 {
		idleDelta := curTotalCPU.idle - prevTotalCPU.idle
		if totalDelta >= idleDelta {
			totalCPUPct = float64(totalDelta-idleDelta) / float64(totalDelta) * 100
		}

		numCores := len(curCores)
		if numCores == 0 {
			numCores = 1
		}
		for i := range procs {
			if prevT, ok := prevProcTicks[procs[i].PID]; ok && curProcTicks[procs[i].PID] >= prevT {
				d := curProcTicks[procs[i].PID] - prevT
				procs[i].CPUPct = (float64(d) / float64(totalDelta)) * float64(numCores) * 100
			}
		}

		elapsed := now.Sub(prevSampleAt).Seconds()
		if elapsed > 0.05 {
			if curDiskR >= prevDiskRead {
				diskReadBps = float64(curDiskR-prevDiskRead) / elapsed
			}
			if curDiskW >= prevDiskWrite {
				diskWriteBps = float64(curDiskW-prevDiskWrite) / elapsed
			}
		}
	}

	for id, cur := range curCores {
		var pct float64
		if prev, ok := prevCores[id]; ok {
			dt := cur.total - prev.total
			di := cur.idle - prev.idle
			if dt > 0 && dt >= di {
				pct = float64(dt-di) / float64(dt) * 100
			}
		}
		coreList = append(coreList, CoreCPU{ID: id, Percent: pct})
	}

	prevTotalCPU = curTotalCPU
	prevCores = curCores
	prevProcTicks = curProcTicks
	prevDiskRead = curDiskR
	prevDiskWrite = curDiskW
	prevSampleAt = now
	stateMu.Unlock()

	sort.Slice(coreList, func(i, j int) bool {
		ni, _ := strconv.Atoi(strings.TrimPrefix(coreList[i].ID, "cpu"))
		nj, _ := strconv.Atoi(strings.TrimPrefix(coreList[j].ID, "cpu"))
		return ni < nj
	})

	sort.Slice(procs, func(i, j int) bool {
		if procs[i].CPUPct != procs[j].CPUPct {
			return procs[i].CPUPct > procs[j].CPUPct
		}
		return procs[i].RSSKB > procs[j].RSSKB
	})

	totalCount := len(procs)
	if len(procs) > 250 {
		procs = procs[:250]
	}

	httputil.WriteJSON(w, http.StatusOK, Snapshot{
		CPUPercent:   totalCPUPct,
		Cores:        coreList,
		MemTotalKB:   memTotal,
		MemUsedKB:    memUsed,
		MemCachedKB:  memCached,
		SwapTotalKB:  swapTotal,
		SwapUsedKB:   swapUsed,
		DiskReadBps:  diskReadBps,
		DiskWriteBps: diskWriteBps,
		ProcessCount: totalCount,
		Processes:    procs,
		TimestampMs:  now.UnixMilli(),
	})
}

// HandleSignal sends a POSIX signal (TERM/KILL/HUP/STOP/CONT) to a process (Admin required).
func HandleSignal(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, false); !ok {
		return
	}
	var req struct {
		PID    int    `json:"pid"`
		Signal string `json:"signal"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil || req.PID <= 1 {
		http.Error(w, "valid pid (> 1) is required", http.StatusBadRequest)
		return
	}

	var sig syscall.Signal
	switch strings.ToUpper(strings.TrimSpace(req.Signal)) {
	case "TERM", "SIGTERM":
		sig = syscall.SIGTERM
	case "KILL", "SIGKILL":
		sig = syscall.SIGKILL
	case "HUP", "SIGHUP":
		sig = syscall.SIGHUP
	case "STOP", "SIGSTOP":
		sig = syscall.SIGSTOP
	case "CONT", "SIGCONT":
		sig = syscall.SIGCONT
	default:
		http.Error(w, "unsupported signal", http.StatusBadRequest)
		return
	}

	if err := syscall.Kill(req.PID, sig); err != nil {
		http.Error(w, "failed to signal process: "+err.Error(), http.StatusBadRequest)
		return
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]any{"status": "signaled", "pid": req.PID})
}
