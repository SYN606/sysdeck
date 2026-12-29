package firewall

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/cmdexec"
	"github.com/user/sysdeck/internal/httputil"
)

var (
	validPortRe    = regexp.MustCompile(`^[0-9]{1,5}(-[0-9]{1,5})?/(tcp|udp)$`)
	validPortNumRe = regexp.MustCompile(`^[0-9]{1,5}(-[0-9]{1,5})?$`)
	validNameRe    = regexp.MustCompile(`^[a-zA-Z0-9_.-]{1,64}$`)
	validTargets   = map[string]bool{
		"default":    true,
		"ACCEPT":     true,
		"%%REJECT%%": true,
		"DROP":       true,
	}
)

type ZoneDetails struct {
	Name         string   `json:"name"`
	Target       string   `json:"target"`
	Interfaces   []string `json:"interfaces"`
	Services     []string `json:"services"`
	Ports        []string `json:"ports"`
	Protocols    []string `json:"protocols"`
	Masquerade   bool     `json:"masquerade"`
	ForwardPorts []string `json:"forward_ports"`
}

// HandleStatus inspects ufw and firewalld state and returns all zones plus details for the selected zone.
func HandleStatus(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	_, ufwErr := exec.LookPath("ufw")
	ufwInstalled := ufwErr == nil

	_, fwErr := exec.LookPath("firewall-cmd")
	fwInstalled := fwErr == nil

	if ufwInstalled && !fwInstalled {
		httputil.WriteJSON(w, http.StatusOK, map[string]any{
			"available":           false,
			"ufw_installed":       true,
			"firewalld_installed": false,
			"reason":              "UFW is installed on this system. Please uninstall UFW and install firewalld to manage rules with firewall-cmd.",
		})
		return
	}

	if !fwInstalled {
		httputil.WriteJSON(w, http.StatusOK, map[string]any{
			"available":           false,
			"ufw_installed":       ufwInstalled,
			"firewalld_installed": false,
			"reason":              "firewalld (firewall-cmd) is not installed on this system.",
		})
		return
	}

	selectedZone := strings.TrimSpace(r.URL.Query().Get("zone"))
	if selectedZone != "" && !validNameRe.MatchString(selectedZone) {
		selectedZone = ""
	}

	var (
		wg             sync.WaitGroup
		defaultZoneOut []byte
		defaultZoneErr error
		zonesOut       []byte
		listAllOut     []byte
		listAllErr     error
	)

	wg.Add(2)
	go func() {
		defer wg.Done()
		defaultZoneOut, defaultZoneErr = cmdexec.Output(ctx, 5*time.Second, "firewall-cmd", "--get-default-zone")
	}()
	go func() {
		defer wg.Done()
		zonesOut, _ = cmdexec.Output(ctx, 5*time.Second, "firewall-cmd", "--get-zones")
	}()
	if selectedZone != "" {
		wg.Add(1)
		go func() {
			defer wg.Done()
			listAllOut, listAllErr = cmdexec.Output(ctx, 10*time.Second, "firewall-cmd", "--zone="+selectedZone, "--list-all")
		}()
	}
	wg.Wait()

	if defaultZoneErr != nil {
		activeOut, activeErr := cmdexec.Output(ctx, 5*time.Second, "systemctl", "is-active", "firewalld")
		svcActive := activeErr == nil && strings.TrimSpace(string(activeOut)) == "active"

		if svcActive && os.Geteuid() != 0 {
			httputil.WriteJSON(w, http.StatusOK, map[string]any{
				"available":           false,
				"ufw_installed":       ufwInstalled,
				"firewalld_installed": true,
				"needs_root":          true,
				"reason":              "firewalld is active, but SysDeck needs root privileges (sudo ./bin/sysdeck) to read and manage firewalld rules.",
			})
			return
		}
		httputil.WriteJSON(w, http.StatusOK, map[string]any{
			"available":           false,
			"ufw_installed":       ufwInstalled,
			"firewalld_installed": true,
			"can_start":           os.Geteuid() == 0,
			"reason":              "firewalld is installed, but the firewalld service is not running.",
		})
		return
	}

	defaultZone := strings.TrimSpace(string(defaultZoneOut))
	zones := strings.Fields(string(zonesOut))

	if selectedZone == "" || listAllErr != nil {
		selectedZone = defaultZone
		listAllOut, _ = cmdexec.Output(ctx, 10*time.Second, "firewall-cmd", "--zone="+selectedZone, "--list-all")
	}

	details := parseZoneListAll(selectedZone, string(listAllOut))

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"available":           true,
		"ufw_installed":       ufwInstalled,
		"firewalld_installed": true,
		"default_zone":        defaultZone,
		"selected_zone":       selectedZone,
		"zones":               zones,
		"zone_details":        details,
		"system_interfaces":   listSystemInterfaces(),
	})
}

func parseZoneListAll(zoneName, out string) ZoneDetails {
	d := ZoneDetails{
		Name:         zoneName,
		Target:       "default",
		Interfaces:   []string{},
		Services:     []string{},
		Ports:        []string{},
		Protocols:    []string{},
		ForwardPorts: []string{},
	}
	inForward := false
	for _, line := range strings.Split(out, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		if strings.HasPrefix(line, "\t") || strings.HasPrefix(line, "        ") {
			if inForward {
				d.ForwardPorts = append(d.ForwardPorts, trimmed)
				continue
			}
		}
		inForward = false

		if val, ok := strings.CutPrefix(trimmed, "target:"); ok {
			d.Target = strings.TrimSpace(val)
		} else if val, ok := strings.CutPrefix(trimmed, "interfaces:"); ok {
			d.Interfaces = strings.Fields(val)
		} else if val, ok := strings.CutPrefix(trimmed, "services:"); ok {
			d.Services = strings.Fields(val)
		} else if val, ok := strings.CutPrefix(trimmed, "ports:"); ok {
			d.Ports = strings.Fields(val)
		} else if val, ok := strings.CutPrefix(trimmed, "protocols:"); ok {
			d.Protocols = strings.Fields(val)
		} else if val, ok := strings.CutPrefix(trimmed, "masquerade:"); ok {
			d.Masquerade = strings.TrimSpace(val) == "yes"
		} else if val, ok := strings.CutPrefix(trimmed, "forward-ports:"); ok {
			inForward = true
			if v := strings.TrimSpace(val); v != "" {
				d.ForwardPorts = append(d.ForwardPorts, v)
			}
		}
	}
	return d
}

func listSystemInterfaces() []string {
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	out := make([]string, 0, len(ifaces))
	for _, iface := range ifaces {
		if iface.Name == "lo" {
			continue
		}
		out = append(out, iface.Name)
	}
	return out
}

func runFirewallPermanentAndReload(ctx context.Context, args ...string) error {
	fullArgs := append([]string{"--permanent"}, args...)
	if out, err := cmdexec.CombinedOutput(ctx, 20*time.Second, "firewall-cmd", fullArgs...); err != nil {
		return fmt.Errorf("%s", strings.TrimSpace(string(out)))
	}
	if out, err := cmdexec.CombinedOutput(ctx, 20*time.Second, "firewall-cmd", "--reload"); err != nil {
		return fmt.Errorf("%s", strings.TrimSpace(string(out)))
	}
	return nil
}

// runFirewallRuntimeAndPermanent applies a rule to both runtime and permanent configs in parallel,
// avoiding slow full-ruleset `firewall-cmd --reload` calls.
func runFirewallRuntimeAndPermanent(ctx context.Context, args ...string) error {
	permArgs := append([]string{"--permanent"}, args...)
	var (
		wg      sync.WaitGroup
		rtOut   []byte
		rtErr   error
		permOut []byte
		permErr error
	)
	wg.Add(2)
	go func() {
		defer wg.Done()
		rtOut, rtErr = cmdexec.CombinedOutput(ctx, 15*time.Second, "firewall-cmd", args...)
	}()
	go func() {
		defer wg.Done()
		permOut, permErr = cmdexec.CombinedOutput(ctx, 15*time.Second, "firewall-cmd", permArgs...)
	}()
	wg.Wait()

	if rtErr != nil {
		return fmt.Errorf("%s", strings.TrimSpace(string(rtOut)))
	}
	if permErr != nil {
		return fmt.Errorf("%s", strings.TrimSpace(string(permOut)))
	}
	return nil
}

func zoneFlag(zone string) []string {
	z := strings.TrimSpace(zone)
	if z != "" && validNameRe.MatchString(z) {
		return []string{"--zone=" + z}
	}
	return nil
}

// HandleCreateZone creates a new permanent firewalld zone.
func HandleCreateZone(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}
	var req struct {
		Name string `json:"name"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil || !validNameRe.MatchString(strings.TrimSpace(req.Name)) {
		http.Error(w, "invalid zone name", http.StatusBadRequest)
		return
	}
	if err := runFirewallPermanentAndReload(r.Context(), "--new-zone="+strings.TrimSpace(req.Name)); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "created"})
}

// HandleDeleteZone deletes a permanent custom firewalld zone.
func HandleDeleteZone(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}
	name := strings.TrimSpace(r.URL.Query().Get("name"))
	if !validNameRe.MatchString(name) {
		http.Error(w, "invalid zone name", http.StatusBadRequest)
		return
	}
	if err := runFirewallPermanentAndReload(r.Context(), "--delete-zone="+name); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
}

// HandleSetZone updates the default firewalld zone.
func HandleSetZone(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}
	var req struct {
		Zone string `json:"zone"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil || !validNameRe.MatchString(strings.TrimSpace(req.Zone)) {
		http.Error(w, "invalid zone name", http.StatusBadRequest)
		return
	}
	if out, err := cmdexec.CombinedOutput(r.Context(), 15*time.Second, "firewall-cmd", "--set-default-zone="+strings.TrimSpace(req.Zone)); err != nil {
		http.Error(w, strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// HandleSetTarget updates a zone's target policy (default, ACCEPT, %%REJECT%%, DROP).
func HandleSetTarget(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}
	var req struct {
		Zone   string `json:"zone"`
		Target string `json:"target"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil || !validTargets[req.Target] {
		http.Error(w, "invalid target policy", http.StatusBadRequest)
		return
	}
	args := append(zoneFlag(req.Zone), "--set-target="+req.Target)
	if err := runFirewallPermanentAndReload(r.Context(), args...); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// HandleSetMasquerade enables or disables NAT masquerading for a zone.
func HandleSetMasquerade(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}
	var req struct {
		Zone    string `json:"zone"`
		Enabled bool   `json:"enabled"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	flag := "--remove-masquerade"
	if req.Enabled {
		flag = "--add-masquerade"
	}
	args := append(zoneFlag(req.Zone), flag)
	if err := runFirewallRuntimeAndPermanent(r.Context(), args...); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// HandleInterfaceAction assigns or removes a network interface from a zone.
func HandleInterfaceAction(add bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if _, ok := auth.RequireAdmin(w, r, true); !ok {
			return
		}
		var req struct {
			Zone  string `json:"zone"`
			Iface string `json:"iface"`
		}
		if err := httputil.DecodeJSON(r, &req); err != nil || !validNameRe.MatchString(strings.TrimSpace(req.Iface)) {
			http.Error(w, "invalid interface name", http.StatusBadRequest)
			return
		}
		flag := "--remove-interface=" + strings.TrimSpace(req.Iface)
		if add {
			flag = "--change-interface=" + strings.TrimSpace(req.Iface)
		}
		args := append(zoneFlag(req.Zone), flag)
		if err := runFirewallRuntimeAndPermanent(r.Context(), args...); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// HandlePortAction adds or removes a permanent port rule in a zone.
func HandlePortAction(add bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if _, ok := auth.RequireAdmin(w, r, true); !ok {
			return
		}
		var req struct {
			Zone string `json:"zone"`
			Port string `json:"port"`
		}
		if err := httputil.DecodeJSON(r, &req); err != nil {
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
		args := append(zoneFlag(req.Zone), flag)
		if err := runFirewallRuntimeAndPermanent(r.Context(), args...); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// HandleServiceAction adds or removes a permanent service rule in a zone.
func HandleServiceAction(add bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if _, ok := auth.RequireAdmin(w, r, true); !ok {
			return
		}
		var req struct {
			Zone    string `json:"zone"`
			Service string `json:"service"`
		}
		if err := httputil.DecodeJSON(r, &req); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}
		svc := strings.TrimSpace(req.Service)
		if !validNameRe.MatchString(svc) {
			http.Error(w, "invalid service name", http.StatusBadRequest)
			return
		}
		flag := "--remove-service=" + svc
		if add {
			flag = "--add-service=" + svc
		}
		args := append(zoneFlag(req.Zone), flag)
		if err := runFirewallRuntimeAndPermanent(r.Context(), args...); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// HandleProtocolAction adds or removes an allowed protocol (e.g. icmp, gre, esp) in a zone.
func HandleProtocolAction(add bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if _, ok := auth.RequireAdmin(w, r, true); !ok {
			return
		}
		var req struct {
			Zone     string `json:"zone"`
			Protocol string `json:"protocol"`
		}
		if err := httputil.DecodeJSON(r, &req); err != nil || !validNameRe.MatchString(strings.TrimSpace(req.Protocol)) {
			http.Error(w, "invalid protocol name", http.StatusBadRequest)
			return
		}
		proto := strings.ToLower(strings.TrimSpace(req.Protocol))
		flag := "--remove-protocol=" + proto
		if add {
			flag = "--add-protocol=" + proto
		}
		args := append(zoneFlag(req.Zone), flag)
		if err := runFirewallRuntimeAndPermanent(r.Context(), args...); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// HandleForwardPortAdd adds a port forwarding rule to a zone.
func HandleForwardPortAdd(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}
	var req struct {
		Zone   string `json:"zone"`
		Port   string `json:"port"`
		Proto  string `json:"proto"`
		ToPort string `json:"toport"`
		ToAddr string `json:"toaddr"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	port := strings.TrimSpace(req.Port)
	toport := strings.TrimSpace(req.ToPort)
	proto := strings.ToLower(strings.TrimSpace(req.Proto))
	toaddr := strings.TrimSpace(req.ToAddr)

	if !validPortNumRe.MatchString(port) || (proto != "tcp" && proto != "udp") {
		http.Error(w, "valid source port and protocol (tcp/udp) are required", http.StatusBadRequest)
		return
	}
	if toport != "" && !validPortNumRe.MatchString(toport) {
		http.Error(w, "invalid target port", http.StatusBadRequest)
		return
	}
	if toaddr != "" && net.ParseIP(toaddr) == nil {
		http.Error(w, "invalid target IP address", http.StatusBadRequest)
		return
	}

	spec := fmt.Sprintf("port=%s:proto=%s", port, proto)
	if toport != "" {
		spec += ":toport=" + toport
	}
	if toaddr != "" {
		spec += ":toaddr=" + toaddr
	}

	args := append(zoneFlag(req.Zone), "--add-forward-port="+spec)
	if err := runFirewallRuntimeAndPermanent(r.Context(), args...); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// HandleForwardPortRemove removes a port forwarding rule from a zone.
func HandleForwardPortRemove(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}
	var req struct {
		Zone string `json:"zone"`
		Rule string `json:"rule"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil || strings.TrimSpace(req.Rule) == "" {
		http.Error(w, "forward rule is required", http.StatusBadRequest)
		return
	}
	args := append(zoneFlag(req.Zone), "--remove-forward-port="+strings.TrimSpace(req.Rule))
	if err := runFirewallRuntimeAndPermanent(r.Context(), args...); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// HandleStartService enables and starts firewalld (requires root + Admin).
func HandleStartService(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}
	if out, err := cmdexec.CombinedOutput(r.Context(), 20*time.Second, "systemctl", "enable", "--now", "firewalld"); err != nil {
		http.Error(w, strings.TrimSpace(string(out)), http.StatusInternalServerError)
		return
	}
	httputil.WriteJSON(w, http.StatusOK, map[string]string{"status": "started"})
}
