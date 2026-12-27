package network

import (
	"encoding/json"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/metrics"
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
	w.Header().Set("Content-Type", "application/json")
	isUbuntu, netplanNeedsNM := checkUbuntuNetplan()

	if _, err := exec.LookPath("nmcli"); err != nil {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"available":        false,
			"installed":        false,
			"is_ubuntu":        isUbuntu,
			"netplan_needs_nm": netplanNeedsNM,
			"reason":           "nmcli (NetworkManager CLI) is not installed on this system.",
		})
		return
	}

	if out, err := exec.Command("nmcli", "-t", "-f", "RUNNING", "general").Output(); err != nil ||
		strings.TrimSpace(string(out)) != "running" {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"available":        false,
			"installed":        true,
			"is_ubuntu":        isUbuntu,
			"netplan_needs_nm": netplanNeedsNM,
			"reason":           "nmcli is installed, but the NetworkManager service is not running.",
		})
		return
	}

	devices := readDevices()
	connections := readConnections()
	wifi := readWifi()

	_ = json.NewEncoder(w).Encode(map[string]any{
		"available":        true,
		"installed":        true,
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
	caller, _ := auth.UserFromContext(r.Context())
	if !caller.IsAdmin {
		http.Error(w, "administrative (sudo) access required", http.StatusForbidden)
		return
	}
	if os.Geteuid() != 0 {
		http.Error(w, "permission denied: run SysDeck with sudo (sudo ./bin/sysdeck) to modify /etc/netplan", http.StatusForbidden)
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

	// Ensure a NetworkManager renderer config exists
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

	if out, err := exec.Command("netplan", "apply").CombinedOutput(); err != nil {
		http.Error(w, "netplan apply failed: "+strings.TrimSpace(string(out)), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "applied"})
}

func readDevices() []Device {
	out, err := exec.Command("nmcli", "-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device").Output()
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
		fillDeviceIP(&dev)
		list = append(list, dev)
	}
	return list
}

func fillDeviceIP(dev *Device) {
	out, err := exec.Command("nmcli", "-t", "-f", "IP4.ADDRESS,IP4.GATEWAY,IP4.DNS", "device", "show", dev.Device).Output()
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

func readConnections() []Connection {
	out, err := exec.Command("nmcli", "-t", "-f", "NAME,UUID,TYPE,DEVICE", "connection", "show").Output()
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

func readWifi() []WifiNetwork {
	out, err := exec.Command("nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list").Output()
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
		caller, _ := auth.UserFromContext(r.Context())
		if !caller.IsAdmin {
			http.Error(w, "administrative (sudo) access required", http.StatusForbidden)
			return
		}
		var req struct {
			Name string `json:"name"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
			http.Error(w, "connection name is required", http.StatusBadRequest)
			return
		}
		if out, err := exec.Command("nmcli", "connection", action, strings.TrimSpace(req.Name)).CombinedOutput(); err != nil {
			http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	}
}

// HandleDeviceAction connects or disconnects a network device (Admin required).
func HandleDeviceAction(action string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		caller, _ := auth.UserFromContext(r.Context())
		if !caller.IsAdmin {
			http.Error(w, "administrative (sudo) access required", http.StatusForbidden)
			return
		}
		var req struct {
			Device string `json:"device"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Device) == "" {
			http.Error(w, "device name is required", http.StatusBadRequest)
			return
		}
		if out, err := exec.Command("nmcli", "device", action, strings.TrimSpace(req.Device)).CombinedOutput(); err != nil {
			http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	}
}

// HandleConnectionDetails returns IPv4 & autoconnect settings for a named connection.
func HandleConnectionDetails(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimSpace(r.URL.Query().Get("name"))
	if name == "" {
		http.Error(w, "connection name is required", http.StatusBadRequest)
		return
	}

	out, err := exec.Command(
		"nmcli", "-t", "-f",
		"ipv4.method,ipv4.addresses,ipv4.gateway,ipv4.dns,connection.autoconnect",
		"connection", "show", name,
	).Output()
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

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(details)
}

type updateConnectionRequest struct {
	Name        string `json:"name"`
	Method      string `json:"method"` // "auto" or "manual"
	Addresses   string `json:"addresses"`
	Gateway     string `json:"gateway"`
	DNS         string `json:"dns"`
	Autoconnect bool   `json:"autoconnect"`
	ApplyNow    bool   `json:"apply_now"`
}

// HandleConnectionUpdate modifies a NetworkManager connection's IPv4 & autoconnect settings (Admin required).
func HandleConnectionUpdate(w http.ResponseWriter, r *http.Request) {
	caller, _ := auth.UserFromContext(r.Context())
	if !caller.IsAdmin {
		http.Error(w, "administrative (sudo) access required", http.StatusForbidden)
		return
	}

	var req updateConnectionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Name) == "" {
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

	if out, err := exec.Command("nmcli", args...).CombinedOutput(); err != nil {
		http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}

	if req.ApplyNow {
		if out, err := exec.Command("nmcli", "connection", "up", name).CombinedOutput(); err != nil {
			http.Error(w, "saved, but failed to bring connection up: "+strings.TrimSpace(string(out)), http.StatusBadRequest)
			return
		}
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "updated"})
}
