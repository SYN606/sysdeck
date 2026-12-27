package firewall

import (
	"encoding/json"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"strings"

	"github.com/user/sysdeck/internal/auth"
)

var (
	validPortRe    = regexp.MustCompile(`^[0-9]{1,5}(-[0-9]{1,5})?/(tcp|udp)$`)
	validServiceRe = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)
)

// HandleStatus inspects ufw and firewalld (firewall-cmd) state and returns active zone rules.
func HandleStatus(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")

	_, ufwErr := exec.LookPath("ufw")
	ufwInstalled := ufwErr == nil

	_, fwErr := exec.LookPath("firewall-cmd")
	fwInstalled := fwErr == nil

	if ufwInstalled && !fwInstalled {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"available":           false,
			"ufw_installed":       true,
			"firewalld_installed": false,
			"reason":              "UFW is installed on this system. Please uninstall UFW and install firewalld to manage rules with firewall-cmd.",
		})
		return
	}

	if !fwInstalled {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"available":           false,
			"ufw_installed":       ufwInstalled,
			"firewalld_installed": false,
			"reason":              "firewalld (firewall-cmd) is not installed on this system.",
		})
		return
	}

	activeOut, activeErr := exec.Command("systemctl", "is-active", "firewalld").Output()
	svcActive := activeErr == nil && strings.TrimSpace(string(activeOut)) == "active"

	stateOut, stateErr := exec.Command("firewall-cmd", "--state").CombinedOutput()
	fwRunning := stateErr == nil && strings.TrimSpace(string(stateOut)) == "running"

	if !fwRunning {
		if svcActive && os.Geteuid() != 0 {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"available":           false,
				"ufw_installed":       ufwInstalled,
				"firewalld_installed": true,
				"needs_root":          true,
				"reason":              "firewalld is active, but SysDeck needs root privileges (sudo ./bin/sysdeck) to read and manage firewalld rules.",
			})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"available":           false,
			"ufw_installed":       ufwInstalled,
			"firewalld_installed": true,
			"can_start":           os.Geteuid() == 0,
			"reason":              "firewalld is installed, but the firewalld service is not running.",
		})
		return
	}

	defaultZoneOut, _ := exec.Command("firewall-cmd", "--get-default-zone").Output()
	zonesOut, _ := exec.Command("firewall-cmd", "--get-zones").Output()
	listAllOut, _ := exec.Command("firewall-cmd", "--list-all").Output()

	services, ports, interfaces := parseListAll(string(listAllOut))

	_ = json.NewEncoder(w).Encode(map[string]any{
		"available":           true,
		"ufw_installed":       ufwInstalled,
		"firewalld_installed": true,
		"default_zone":        strings.TrimSpace(string(defaultZoneOut)),
		"zones":               strings.Fields(string(zonesOut)),
		"services":            services,
		"ports":               ports,
		"interfaces":          interfaces,
	})
}

func parseListAll(out string) (services, ports, interfaces []string) {
	for _, line := range strings.Split(out, "\n") {
		trimmed := strings.TrimSpace(line)
		if val, ok := strings.CutPrefix(trimmed, "services:"); ok {
			services = strings.Fields(val)
		} else if val, ok := strings.CutPrefix(trimmed, "ports:"); ok {
			ports = strings.Fields(val)
		} else if val, ok := strings.CutPrefix(trimmed, "interfaces:"); ok {
			interfaces = strings.Fields(val)
		}
	}
	return services, ports, interfaces
}

// HandlePortAction adds or removes a permanent port rule and reloads firewalld (Admin required).
func HandlePortAction(add bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		caller, _ := auth.UserFromContext(r.Context())
		if !caller.IsAdmin {
			http.Error(w, "administrative (sudo) access required", http.StatusForbidden)
			return
		}

		var req struct {
			Port string `json:"port"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		port := strings.TrimSpace(req.Port)
		if !validPortRe.MatchString(port) {
			http.Error(w, "invalid port format (expected e.g. 8080/tcp)", http.StatusBadRequest)
			return
		}

		flag := "--remove-port=" + port
		if add {
			flag = "--add-port=" + port
		}
		if out, err := exec.Command("firewall-cmd", "--permanent", flag).CombinedOutput(); err != nil {
			http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
			return
		}
		if out, err := exec.Command("firewall-cmd", "--reload").CombinedOutput(); err != nil {
			http.Error(w, strings.TrimSpace(string(out)), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	}
}

// HandleServiceAction adds or removes a permanent service rule and reloads firewalld (Admin required).
func HandleServiceAction(add bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		caller, _ := auth.UserFromContext(r.Context())
		if !caller.IsAdmin {
			http.Error(w, "administrative (sudo) access required", http.StatusForbidden)
			return
		}

		var req struct {
			Service string `json:"service"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		svc := strings.TrimSpace(req.Service)
		if !validServiceRe.MatchString(svc) {
			http.Error(w, "invalid service name", http.StatusBadRequest)
			return
		}

		flag := "--remove-service=" + svc
		if add {
			flag = "--add-service=" + svc
		}
		if out, err := exec.Command("firewall-cmd", "--permanent", flag).CombinedOutput(); err != nil {
			http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
			return
		}
		if out, err := exec.Command("firewall-cmd", "--reload").CombinedOutput(); err != nil {
			http.Error(w, strings.TrimSpace(string(out)), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	}
}

// HandleSetZone updates the default firewalld zone (Admin required).
func HandleSetZone(w http.ResponseWriter, r *http.Request) {
	caller, _ := auth.UserFromContext(r.Context())
	if !caller.IsAdmin {
		http.Error(w, "administrative (sudo) access required", http.StatusForbidden)
		return
	}

	var req struct {
		Zone string `json:"zone"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	zone := strings.TrimSpace(req.Zone)
	if !validServiceRe.MatchString(zone) {
		http.Error(w, "invalid zone name", http.StatusBadRequest)
		return
	}

	if out, err := exec.Command("firewall-cmd", "--set-default-zone="+zone).CombinedOutput(); err != nil {
		http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
}

// HandleStartService enables and starts firewalld (requires root + Admin).
func HandleStartService(w http.ResponseWriter, r *http.Request) {
	caller, _ := auth.UserFromContext(r.Context())
	if !caller.IsAdmin || os.Geteuid() != 0 {
		http.Error(w, "root privileges (sudo ./bin/sysdeck) and Admin access required", http.StatusForbidden)
		return
	}
	if out, err := exec.Command("systemctl", "enable", "--now", "firewalld").CombinedOutput(); err != nil {
		http.Error(w, strings.TrimSpace(string(out)), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "started"})
}
