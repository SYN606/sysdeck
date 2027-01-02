package config

import (
	"path/filepath"
	"testing"
)

func TestResolveListenAddr(t *testing.T) {
	tests := []struct {
		name    string
		base    string
		port    int
		lan     bool
		noLan   bool
		want    string
		wantErr bool
	}{
		{"default localhost", "127.0.0.1:9090", 0, false, false, "127.0.0.1:9090", false},
		{"port override", "127.0.0.1:9090", 8080, false, false, "127.0.0.1:8080", false},
		{"enable lan", "127.0.0.1:9090", 9090, true, false, ":9090", false},
		{"disable lan", ":9090", 0, false, true, "127.0.0.1:9090", false},
		{"conflict lan flags", "127.0.0.1:9090", 0, true, true, "", true},
		{"invalid port", "127.0.0.1:9090", 70000, false, false, "", true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := ResolveListenAddr(tc.base, tc.port, tc.lan, tc.noLan)
			if (err != nil) != tc.wantErr {
				t.Fatalf("err = %v, wantErr = %v", err, tc.wantErr)
			}
			if got != tc.want {
				t.Fatalf("got %q, want %q", got, tc.want)
			}
		})
	}
}

func TestWriteAndReadTOML(t *testing.T) {
	cfgPath := filepath.Join(t.TempDir(), "config.toml")
	want := FileConfig{
		Listen:        ":8443",
		Port:          8443,
		LAN:           true,
		PAMService:    "login",
		TLSSelfSigned: false,
		TLSCert:       "/etc/ssl/cert.pem",
		TLSKey:        "/etc/ssl/key.pem",
		CookieSecure:  false,
	}

	if err := WriteTOML(cfgPath, want); err != nil {
		t.Fatalf("WriteTOML failed: %v", err)
	}
	got, err := ReadTOML(cfgPath)
	if err != nil {
		t.Fatalf("ReadTOML failed: %v", err)
	}
	if got != want {
		t.Fatalf("got %+v, want %+v", got, want)
	}
}
