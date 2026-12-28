package firewall

import (
	"reflect"
	"testing"
)

func TestParseZoneListAll(t *testing.T) {
	sample := `public (active)
  target: default
  icmp-block-inversion: no
  interfaces: eth0 wlan0
  sources:
  services: dhcpv6-client ssh https
  ports: 8080/tcp 9090-9095/udp
  protocols: icmp
  forward: yes
  masquerade: yes
  forward-ports:
	port=80:proto=tcp:toport=8080:toaddr=
        port=443:proto=tcp:toport=8443:toaddr=10.0.0.2
  source-ports:
  icmp-blocks:
  rich rules:
`

	got := parseZoneListAll("public", sample)
	want := ZoneDetails{
		Name:       "public",
		Target:     "default",
		Interfaces: []string{"eth0", "wlan0"},
		Services:   []string{"dhcpv6-client", "ssh", "https"},
		Ports:      []string{"8080/tcp", "9090-9095/udp"},
		Protocols:  []string{"icmp"},
		Masquerade: true,
		ForwardPorts: []string{
			"port=80:proto=tcp:toport=8080:toaddr=",
			"port=443:proto=tcp:toport=8443:toaddr=10.0.0.2",
		},
	}

	if !reflect.DeepEqual(got, want) {
		t.Fatalf("parseZoneListAll mismatch:\n got: %+v\nwant: %+v", got, want)
	}

	empty := parseZoneListAll("dmz", "")
	if empty.Name != "dmz" || empty.Target != "default" || empty.Masquerade {
		t.Fatalf("unexpected empty zone defaults: %+v", empty)
	}
	if empty.Interfaces == nil || empty.Services == nil || empty.Ports == nil || empty.Protocols == nil || empty.ForwardPorts == nil {
		t.Fatalf("expected non-nil empty slices for JSON serialization: %+v", empty)
	}
}

func TestFirewallValidators(t *testing.T) {
	if !validPortRe.MatchString("80/tcp") || !validPortRe.MatchString("9000-9010/udp") {
		t.Fatal("expected valid ports to match validPortRe")
	}
	if validPortRe.MatchString("80/icmp") || validPortRe.MatchString("80/tcp;rm") {
		t.Fatal("expected invalid ports to be rejected by validPortRe")
	}

	if !validPortNumRe.MatchString("443") || !validPortNumRe.MatchString("8000-8080") {
		t.Fatal("expected valid port numbers to match validPortNumRe")
	}
	if validPortNumRe.MatchString("443/tcp") || validPortNumRe.MatchString("abc") {
		t.Fatal("expected invalid port numbers to be rejected by validPortNumRe")
	}

	if !validNameRe.MatchString("my-zone_1.0") || validNameRe.MatchString("../bad") || validNameRe.MatchString("bad zone") {
		t.Fatal("unexpected validNameRe behavior")
	}

	for _, target := range []string{"default", "ACCEPT", "%%REJECT%%", "DROP"} {
		if !validTargets[target] {
			t.Fatalf("expected target %q to be valid", target)
		}
	}
	if validTargets["ALLOW"] {
		t.Fatal("expected ALLOW to be rejected as target")
	}
}
