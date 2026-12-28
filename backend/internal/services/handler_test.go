package services

import (
	"strings"
	"testing"
)

func TestMergeSystemdServices(t *testing.T) {
	units := `
ssh.service loaded active running OpenBSD Secure Shell server
docker.service loaded failed failed Docker Application Container Engine
`
	unitFiles := `
ssh.service enabled
docker.service enabled
apache2.service disabled
`

	svcs := mergeSystemdServices(units, unitFiles)
	if len(svcs) != 3 {
		t.Fatalf("expected 3 services, got %d: %+v", len(svcs), svcs)
	}

	// Sorted alphabetically: apache2, docker, ssh
	if svcs[0].Name != "apache2.service" || svcs[0].ActiveState != "inactive" || svcs[0].Autostart {
		t.Fatalf("unexpected apache2 entry: %+v", svcs[0])
	}
	if svcs[1].Name != "docker.service" || svcs[1].ActiveState != "failed" || !svcs[1].Autostart {
		t.Fatalf("unexpected docker entry: %+v", svcs[1])
	}
	if svcs[2].Name != "ssh.service" || svcs[2].SubState != "running" || svcs[2].Description != "OpenBSD Secure Shell server" {
		t.Fatalf("unexpected ssh entry: %+v", svcs[2])
	}
}

func TestServiceValidators(t *testing.T) {
	if !validServiceRe.MatchString("nginx.service") || !validServiceRe.MatchString("user@1000.service") {
		t.Fatal("expected valid systemd unit names to pass")
	}
	if validServiceRe.MatchString("nginx;rm -rf /") || validServiceRe.MatchString("../bad") {
		t.Fatal("expected unsafe unit names to be rejected")
	}
	for _, act := range []string{"start", "stop", "restart", "reload", "enable", "disable"} {
		if !allowedActions[act] {
			t.Fatalf("expected %q to be allowed", act)
		}
	}
	if allowedActions["mask"] || allowedActions["rm"] {
		t.Fatal("unexpected action allowed")
	}
}

func TestNormalizeNewServiceNameAndUnitContent(t *testing.T) {
	name, ok := normalizeNewServiceName("my-app")
	if !ok || name != "my-app.service" {
		t.Fatalf("expected my-app.service, got %q (ok=%v)", name, ok)
	}
	name2, ok := normalizeNewServiceName("worker.service")
	if !ok || name2 != "worker.service" {
		t.Fatalf("expected worker.service, got %q (ok=%v)", name2, ok)
	}
	if _, ok := normalizeNewServiceName("../evil"); ok {
		t.Fatal("expected path traversal name to be rejected")
	}

	unit := buildUnitFileContent(createServiceRequest{
		Name:             "my-app",
		Description:      "My App",
		ExecStart:        "/usr/local/bin/myapp --port 8080",
		WorkingDirectory: "/opt/myapp",
		User:             "syn",
		Restart:          "always",
		After:            "network-online.target",
		Environment:      "PORT=8080\nENV=prod",
	}, "my-app.service")

	for _, want := range []string{
		"Description=My App",
		"After=network-online.target",
		"User=syn",
		"WorkingDirectory=/opt/myapp",
		`Environment="PORT=8080"`,
		`Environment="ENV=prod"`,
		"ExecStart=/usr/local/bin/myapp --port 8080",
		"Restart=always",
		"WantedBy=multi-user.target",
	} {
		if !strings.Contains(unit, want) {
			t.Fatalf("expected unit file to contain %q, got:\n%s", want, unit)
		}
	}
}
