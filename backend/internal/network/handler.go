package network

import (
	"context"
	"encoding/json"
	"fmt"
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
	"github.com/user/sysdeck/internal/metrics"
)

var (
	validNetNameRe = regexp.MustCompile(`^[a-zA-Z0-9_.-]{1,32}$`)
	validBondModes = map[string]bool{
		"balance-rr":    true,
		"active-backup": true,
		"balance-xor":   true,
		"broadcast":     true,
		"802.3ad":       true,
		"balance-tlb":   true,
		"balance-alb":   true,
	}
	validTeamRunners = map[string]bool{
		"roundrobin":   true,
		"activebackup": true,
		"loadbalance":  true,
		"lacp":         true,
		"broadcast":    true,
	}
)

type Device struct {
	Device     string `json:"device"`
	Type       string `json:"type"`
	State      string `json:"state"`
	Connection string `json:"connection"`
	IPv4       string `json:"ipv4"`
	Gateway    string `json:"gateway"`
	DNS        string `json:"dns"`
}

type Connection struct {
	Name   string `json:"name"`
	UUID   string `json:"uuid"`
	Type   string `json:"type"`
	Device string `json:"device"`
	Active bool   `json:"active"`
}

type WifiNetwork struct {
	SSID     string `json:"ssid"`
	Signal   string `json:"signal"`
	Security string `json:"security"`
	Active   bool   `json:"active"`
}

// HandleStatus inspects NetworkManager via nmcli and returns devices, connections, and Wi-Fi networks.
func HandleStatus(w http.ResponseWriter, r *http.Request) {
	isUbuntu, netplanNeedsNM := checkUbuntuNetplan()

	if _, err := exec.LookPath("nmcli"); err != nil {
		httputil.WriteJSON(w, http.StatusOK, map[string]any{
			"available":        false,
			"installed":        false,
			"is_ubuntu":        isUbuntu,
			"netplan_needs_nm": netplanNeedsNM,
			"reason":           "nmcli (NetworkManager CLI) is not installed on this system.",
		})
		return
	}

	if out, err := cmdexec.Output(r.Context(), 10*time.Second, "nmcli", "-t", "-f", "RUNNING", "general"); err != nil ||
		strings.TrimSpace(string(out)) != "running" {
		httputil.WriteJSON(w, http.StatusOK, map[string]any{
			"available":        false,
			"installed":        true,
			"is_ubuntu":        isUbuntu,
			"netplan_needs_nm": netplanNeedsNM,
			"reason":           "nmcli is installed, but the NetworkManager service is not running.",
		})
		return
	}

	ctx := r.Context()
	devices := readDevices(ctx)
	connections := readConnections(ctx)
	wifi := readWifi(ctx)
	_, teamdErr := exec.LookPath("teamd")

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"available":        true,
		"installed":        true,
		"teamd_available":  teamdErr == nil,
		"is_ubuntu":        isUbuntu,
		"netplan_needs_nm": netplanNeedsNM,
		"devices":          devices,
		"connections":      connections,
		"wifi":             wifi,
	})
}

func checkUbuntuNetplan() (bool, bool) {
	_, osID, osIDLike := metrics.ReadDistroInfo()
	isUbuntu := osID == "ubuntu" || strings.Contains(osIDLike, "ubuntu")
	if !isUbuntu {
		return false, false
	}

	matches, err := filepath.Glob("/etc/netplan/*.yaml")
	if err != nil || len(matches) == 0 {
		return true, true
	}

	hasNM := false
	hasNetworkd := false
	for _, p := range matches {
		data, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		text := string(data)
		if strings.Contains(text, "renderer: NetworkManager") {
			hasNM = true
		}
		if strings.Contains(text, "renderer: networkd") {
			hasNetworkd = true
		}
	}
	return true, !hasNM || hasNetworkd
}

// HandleNetplanUseNM configures Netplan on Ubuntu to use NetworkManager as renderer and applies it.
func HandleNetplanUseNM(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}

	matches, _ := filepath.Glob("/etc/netplan/*.yaml")
	for _, p := range matches {
		data, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		text := string(data)
		if strings.Contains(text, "renderer: networkd") {
			updated := strings.ReplaceAll(text, "renderer: networkd", "renderer: NetworkManager")
			if err := os.WriteFile(p, []byte(updated), 0600); err != nil {
				http.Error(w, "failed to update "+p+": "+err.Error(), http.StatusInternalServerError)
				return
			}
		}
	}

	nmCfgPath := "/etc/netplan/01-network-manager-all.yaml"
	if len(matches) == 0 {
		content := "network:\n  version: 2\n  renderer: NetworkManager\n"
		if err := os.WriteFile(nmCfgPath, []byte(content), 0600); err != nil {
			http.Error(w, "failed to write netplan config: "+err.Error(), http.StatusInternalServerError)
			return
		}
	} else {
		_, stillNeeds := checkUbuntuNetplan()
		if stillNeeds {
			content := "network:\n  version: 2\n  renderer: NetworkManager\n"
			if err := os.WriteFile("/etc/netplan/99-sysdeck-networkmanager.yaml", []byte(content), 0600); err != nil {
				http.Error(w, "failed to write netplan override: "+err.Error(), http.StatusInternalServerError)
				return
			}
		}
	}

	if out, err := cmdexec.CombinedOutput(r.Context(), 30*time.Second, "netplan", "apply"); err != nil {
		http.Error(w, "netplan apply failed: "+strings.TrimSpace(string(out)), http.StatusInternalServerError)
		return
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "applied"})
}

func readDevices(ctx context.Context) []Device {
	out, err := cmdexec.Output(ctx, 10*time.Second, "nmcli", "-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device")
	if err != nil {
		return nil
	}

	var list []Device
	for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		if line == "" {
			continue
		}
		parts := splitEscapedColon(line)
		if len(parts) < 4 {
			continue
		}
		dev := Device{
			Device:     parts[0],
			Type:       parts[1],
			State:      parts[2],
			Connection: parts[3],
		}
		if dev.Type == "loopback" {
			dev.IPv4 = "127.0.0.1/8"
		} else {
			fillDeviceIP(ctx, &dev)
		}
		list = append(list, dev)
	}
	return list
}

func fillDeviceIP(ctx context.Context, dev *Device) {
	out, err := cmdexec.Output(ctx, 5*time.Second, "nmcli", "-t", "-f", "IP4.ADDRESS,IP4.GATEWAY,IP4.DNS", "device", "show", dev.Device)
	if err != nil {
		return
	}
	for _, line := range strings.Split(string(out), "\n") {
		k, v, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		v = strings.TrimSpace(v)
		switch {
		case strings.HasPrefix(k, "IP4.ADDRESS") && dev.IPv4 == "":
			dev.IPv4 = v
		case k == "IP4.GATEWAY" && dev.Gateway == "":
			dev.Gateway = v
		case strings.HasPrefix(k, "IP4.DNS") && dev.DNS == "":
			dev.DNS = v
		}
	}
}

func readConnections(ctx context.Context) []Connection {
	out, err := cmdexec.Output(ctx, 10*time.Second, "nmcli", "-t", "-f", "NAME,UUID,TYPE,DEVICE", "connection", "show")
	if err != nil {
		return nil
	}
	var list []Connection
	for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		if line == "" {
			continue
		}
		parts := splitEscapedColon(line)
		if len(parts) < 4 {
			continue
		}
		list = append(list, Connection{
			Name:   parts[0],
			UUID:   parts[1],
			Type:   parts[2],
			Device: parts[3],
			Active: parts[3] != "" && parts[3] != "--",
		})
	}
	return list
}

func readWifi(ctx context.Context) []WifiNetwork {
	out, err := cmdexec.Output(ctx, 10*time.Second, "nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list")
	if err != nil {
		return nil
	}
	var list []WifiNetwork
	for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		if line == "" {
			continue
		}
		parts := splitEscapedColon(line)
		if len(parts) < 4 || parts[1] == "" {
			continue
		}
		list = append(list, WifiNetwork{
			Active:   parts[0] == "*",
			SSID:     parts[1],
			Signal:   parts[2],
			Security: parts[3],
		})
	}
	return list
}

// splitEscapedColon splits nmcli -t output on unescaped ':'.
func splitEscapedColon(s string) []string {
	var parts []string
	var cur strings.Builder
	escaped := false
	for i := 0; i < len(s); i++ {
		c := s[i]
		if escaped {
			cur.WriteByte(c)
			escaped = false
			continue
		}
		if c == '\\' {
			escaped = true
			continue
		}
		if c == ':' {
			parts = append(parts, cur.String())
			cur.Reset()
			continue
		}
		cur.WriteByte(c)
	}
	parts = append(parts, cur.String())
	return parts
}

// HandleConnectionAction brings a connection up or down (Admin required).
func HandleConnectionAction(action string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if _, ok := auth.RequireAdmin(w, r, false); !ok {
			return
		}
		var req struct {
			Name string `json:"name"`
		}
		if err := httputil.DecodeJSON(r, &req); err != nil || strings.TrimSpace(req.Name) == "" {
			http.Error(w, "connection name is required", http.StatusBadRequest)
			return
		}
		if out, err := cmdexec.CombinedOutput(r.Context(), 25*time.Second, "nmcli", "connection", action, strings.TrimSpace(req.Name)); err != nil {
			http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
			return
		}
		httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// HandleDeviceAction connects or disconnects a network device (Admin required).
func HandleDeviceAction(action string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if _, ok := auth.RequireAdmin(w, r, false); !ok {
			return
		}
		var req struct {
			Device string `json:"device"`
		}
		if err := httputil.DecodeJSON(r, &req); err != nil || strings.TrimSpace(req.Device) == "" {
			http.Error(w, "device name is required", http.StatusBadRequest)
			return
		}
		if out, err := cmdexec.CombinedOutput(r.Context(), 25*time.Second, "nmcli", "device", action, strings.TrimSpace(req.Device)); err != nil {
			http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
			return
		}
		httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// HandleConnectionDetails returns IPv4 & autoconnect settings for a named connection.
func HandleConnectionDetails(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimSpace(r.URL.Query().Get("name"))
	if name == "" {
		http.Error(w, "connection name is required", http.StatusBadRequest)
		return
	}

	out, err := cmdexec.Output(
		r.Context(), 10*time.Second,
		"nmcli", "-t", "-f",
		"ipv4.method,ipv4.addresses,ipv4.gateway,ipv4.dns,connection.autoconnect",
		"connection", "show", name,
	)
	if err != nil {
		http.Error(w, "failed to read connection details", http.StatusBadRequest)
		return
	}

	details := map[string]any{
		"name":        name,
		"method":      "auto",
		"addresses":   "",
		"gateway":     "",
		"dns":         "",
		"autoconnect": true,
	}

	for _, line := range strings.Split(string(out), "\n") {
		k, v, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		v = strings.TrimSpace(v)
		switch k {
		case "ipv4.method":
			if v != "" {
				details["method"] = v
			}
		case "ipv4.addresses":
			details["addresses"] = v
		case "ipv4.gateway":
			details["gateway"] = v
		case "ipv4.dns":
			details["dns"] = v
		case "connection.autoconnect":
			details["autoconnect"] = v == "yes"
		}
	}

	httputil.WriteJSON(w, http.StatusOK, details)
}

type updateConnectionRequest struct {
	Name        string `json:"name"`
	Method      string `json:"method"`
	Addresses   string `json:"addresses"`
	Gateway     string `json:"gateway"`
	DNS         string `json:"dns"`
	Autoconnect bool   `json:"autoconnect"`
	ApplyNow    bool   `json:"apply_now"`
}

// HandleConnectionUpdate modifies a NetworkManager connection's IPv4 & autoconnect settings (Admin required).
func HandleConnectionUpdate(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, false); !ok {
		return
	}

	var req updateConnectionRequest
	if err := httputil.DecodeJSON(r, &req); err != nil || strings.TrimSpace(req.Name) == "" {
		http.Error(w, "connection name is required", http.StatusBadRequest)
		return
	}
	name := strings.TrimSpace(req.Name)
	method := strings.TrimSpace(req.Method)
	if method != "manual" {
		method = "auto"
	}

	autoStr := "no"
	if req.Autoconnect {
		autoStr = "yes"
	}

	args := []string{"connection", "modify", name, "connection.autoconnect", autoStr, "ipv4.method", method}
	if method == "manual" {
		args = append(args,
			"ipv4.addresses", strings.TrimSpace(req.Addresses),
			"ipv4.gateway", strings.TrimSpace(req.Gateway),
			"ipv4.dns", strings.TrimSpace(req.DNS),
		)
	} else {
		args = append(args,
			"ipv4.addresses", "",
			"ipv4.gateway", "",
			"ipv4.dns", strings.TrimSpace(req.DNS),
		)
	}

	if out, err := cmdexec.CombinedOutput(r.Context(), 20*time.Second, "nmcli", args...); err != nil {
		http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}

	if req.ApplyNow {
		if out, err := cmdexec.CombinedOutput(r.Context(), 25*time.Second, "nmcli", "connection", "up", name); err != nil {
			http.Error(w, "saved, but failed to bring connection up: "+strings.TrimSpace(string(out)), http.StatusBadRequest)
			return
		}
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "updated"})
}

// IfaceStats holds cumulative RX/TX byte counters for an interface.
type IfaceStats struct {
	RxBytes uint64 `json:"rx_bytes"`
	TxBytes uint64 `json:"tx_bytes"`
}

// HandleStats returns cumulative /proc/net/dev RX/TX bytes for live throughput graphs.
func HandleStats(w http.ResponseWriter, r *http.Request) {
	data, err := os.ReadFile("/proc/net/dev")
	if err != nil {
		httputil.WriteJSON(w, http.StatusOK, map[string]any{
			"rx_bytes":     uint64(0),
			"tx_bytes":     uint64(0),
			"timestamp_ms": time.Now().UnixMilli(),
			"interfaces":   map[string]IfaceStats{},
		})
		return
	}
	totalRx, totalTx, ifaces := parseProcNetDev(string(data))
	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"rx_bytes":     totalRx,
		"tx_bytes":     totalTx,
		"timestamp_ms": time.Now().UnixMilli(),
		"interfaces":   ifaces,
	})
}

func parseProcNetDev(content string) (uint64, uint64, map[string]IfaceStats) {
	ifaces := make(map[string]IfaceStats)
	var totalRx, totalTx uint64
	for _, line := range strings.Split(content, "\n") {
		name, rest, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		name = strings.TrimSpace(name)
		if name == "" || name == "lo" {
			continue
		}
		fields := strings.Fields(rest)
		if len(fields) < 9 {
			continue
		}
		rx, err1 := strconv.ParseUint(fields[0], 10, 64)
		tx, err2 := strconv.ParseUint(fields[8], 10, 64)
		if err1 != nil || err2 != nil {
			continue
		}
		ifaces[name] = IfaceStats{RxBytes: rx, TxBytes: tx}
		totalRx += rx
		totalTx += tx
	}
	return totalRx, totalTx, ifaces
}

// HandleNetworkLogs returns recent NetworkManager journal lines.
func HandleNetworkLogs(w http.ResponseWriter, r *http.Request) {
	out, err := cmdexec.Output(
		r.Context(), 5*time.Second,
		"journalctl", "-u", "NetworkManager", "-n", "15", "--no-pager", "-o", "short-iso",
	)
	var lines []string
	if err == nil {
		for _, l := range strings.Split(string(out), "\n") {
			if t := strings.TrimSpace(l); t != "" {
				lines = append(lines, t)
			}
		}
	}
	if lines == nil {
		lines = []string{}
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]any{"lines": lines})
}

func attachBondTeamMembers(ctx context.Context, masterName, slaveType string, interfaces []string) error {
	for _, rawIface := range interfaces {
		iface := strings.TrimSpace(rawIface)
		if !validNetNameRe.MatchString(iface) {
			continue
		}
		slaveName := masterName + "-" + iface
		if out, err := cmdexec.CombinedOutput(ctx, 15*time.Second,
			"nmcli", "connection", "add", "type", "ethernet",
			"slave-type", slaveType, "con-name", slaveName, "ifname", iface, "master", masterName,
		); err != nil {
			return fmt.Errorf("%s created, but failed to attach %s: %s", slaveType, iface, strings.TrimSpace(string(out)))
		}
	}
	return nil
}

func bringUpConnection(ctx context.Context, name string) map[string]string {
	resp := map[string]string{"status": "created", "name": name}
	if out, err := cmdexec.CombinedOutput(ctx, 20*time.Second, "nmcli", "connection", "up", name); err != nil {
		resp["warning"] = strings.TrimSpace(string(out))
	}
	return resp
}

// HandleCreateBond creates an nmcli NIC bond and enslaves the selected interfaces (Admin required).
func HandleCreateBond(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, false); !ok {
		return
	}
	var req struct {
		Name       string   `json:"name"`
		Mode       string   `json:"mode"`
		Primary    string   `json:"primary"`
		Miimon     int      `json:"miimon"`
		Interfaces []string `json:"interfaces"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	name := strings.TrimSpace(req.Name)
	mode := strings.TrimSpace(req.Mode)
	if !validNetNameRe.MatchString(name) || !validBondModes[mode] {
		http.Error(w, "invalid bond name or mode", http.StatusBadRequest)
		return
	}
	if req.Miimon <= 0 || req.Miimon > 10000 {
		req.Miimon = 100
	}
	if len(req.Interfaces) == 0 {
		http.Error(w, "select at least one member interface", http.StatusBadRequest)
		return
	}

	opts := "mode=" + mode + ",miimon=" + strconv.Itoa(req.Miimon)
	if mode == "active-backup" && validNetNameRe.MatchString(strings.TrimSpace(req.Primary)) {
		opts += ",primary=" + strings.TrimSpace(req.Primary)
	}

	ctx := r.Context()
	if out, err := cmdexec.CombinedOutput(ctx, 20*time.Second,
		"nmcli", "connection", "add", "type", "bond",
		"con-name", name, "ifname", name, "bond.options", opts,
	); err != nil {
		http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}

	if err := attachBondTeamMembers(ctx, name, "bond", req.Interfaces); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	httputil.WriteJSON(w, http.StatusCreated, bringUpConnection(ctx, name))
}

// HandleCreateTeam creates an nmcli NIC team using teamd and enslaves selected interfaces (Admin required).
func HandleCreateTeam(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, false); !ok {
		return
	}
	if _, err := exec.LookPath("teamd"); err != nil {
		http.Error(w, "teamd is not installed on this system. Install teamd (e.g. sudo apt install teamd or sudo dnf install teamd) to enable NIC teaming.", http.StatusBadRequest)
		return
	}

	var req struct {
		Name       string   `json:"name"`
		Runner     string   `json:"runner"`
		Interfaces []string `json:"interfaces"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	name := strings.TrimSpace(req.Name)
	runner := strings.TrimSpace(req.Runner)
	if !validNetNameRe.MatchString(name) || !validTeamRunners[runner] {
		http.Error(w, "invalid team name or runner", http.StatusBadRequest)
		return
	}
	if len(req.Interfaces) == 0 {
		http.Error(w, "select at least one member interface", http.StatusBadRequest)
		return
	}

	cfgBytes, _ := json.Marshal(map[string]any{
		"runner": map[string]string{"name": runner},
	})

	ctx := r.Context()
	if out, err := cmdexec.CombinedOutput(ctx, 20*time.Second,
		"nmcli", "connection", "add", "type", "team",
		"con-name", name, "ifname", name, "team.config", string(cfgBytes),
	); err != nil {
		http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}

	if err := attachBondTeamMembers(ctx, name, "team", req.Interfaces); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	httputil.WriteJSON(w, http.StatusCreated, bringUpConnection(ctx, name))
}

// HandleDeleteConnection deletes a saved NetworkManager connection (Admin required).
func HandleDeleteConnection(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, false); !ok {
		return
	}
	name := strings.TrimSpace(r.URL.Query().Get("name"))
	if name == "" {
		http.Error(w, "connection name is required", http.StatusBadRequest)
		return
	}
	if out, err := cmdexec.CombinedOutput(r.Context(), 20*time.Second, "nmcli", "connection", "delete", name); err != nil {
		http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}
