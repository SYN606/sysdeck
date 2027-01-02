package config

import (
	"crypto/rand"
	"encoding/hex"
	"flag"
	"fmt"
	"log"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Version is the semantic version of SysDeck (overridden at build time via -ldflags).
var Version = "0.6.2"

// DefaultConfigPath is the system-wide TOML configuration file path.
const DefaultConfigPath = "/etc/sysdeck/config.toml"

// FileConfig represents persistent settings stored in /etc/sysdeck/config.toml.
type FileConfig struct {
	Listen        string
	Port          int
	LAN           bool
	PAMService    string
	TLSSelfSigned bool
	TLSCert       string
	TLSKey        string
	CookieSecure  bool
}

// DefaultFileConfig returns the default configuration values.
func DefaultFileConfig() FileConfig {
	return FileConfig{
		Listen:        "127.0.0.1:9090",
		Port:          9090,
		LAN:           false,
		PAMService:    "sysdeck",
		TLSSelfSigned: true,
		CookieSecure:  true,
	}
}

// ReadTOML loads configuration from a TOML file, falling back to defaults for missing keys.
func ReadTOML(path string) (FileConfig, error) {
	fc := DefaultFileConfig()
	data, err := os.ReadFile(path)
	if err != nil {
		return fc, err
	}
	for _, line := range strings.Split(string(data), "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") || strings.HasPrefix(trimmed, "[") {
			continue
		}
		if idx := strings.IndexByte(trimmed, '#'); idx >= 0 {
			// Strip trailing inline comments outside quotes
			before := trimmed[:idx]
			if strings.Count(before, `"`)%2 == 0 {
				trimmed = strings.TrimSpace(before)
			}
		}
		k, v, ok := strings.Cut(trimmed, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.TrimSpace(v)
		unquoted := strings.Trim(v, `"'`)

		switch k {
		case "listen":
			if unquoted != "" {
				fc.Listen = unquoted
			}
		case "port":
			if p, err := strconv.Atoi(unquoted); err == nil && p > 0 && p <= 65535 {
				fc.Port = p
			}
		case "lan":
			fc.LAN = unquoted == "true"
		case "pam_service":
			if unquoted != "" {
				fc.PAMService = unquoted
			}
		case "tls_self_signed":
			fc.TLSSelfSigned = unquoted == "true"
		case "tls_cert":
			fc.TLSCert = unquoted
		case "tls_key":
			fc.TLSKey = unquoted
		case "cookie_secure":
			fc.CookieSecure = unquoted == "true"
		}
	}
	return fc, nil
}

// WriteTOML atomically persists FileConfig to path (creating parent directories if needed).
func WriteTOML(path string, fc FileConfig) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	content := fmt.Sprintf(`# SysDeck Configuration
listen = %q
port = %d
lan = %t
pam_service = %q
tls_self_signed = %t
tls_cert = %q
tls_key = %q
cookie_secure = %t
`, fc.Listen, fc.Port, fc.LAN, fc.PAMService, fc.TLSSelfSigned, fc.TLSCert, fc.TLSKey, fc.CookieSecure)

	tmp, err := os.CreateTemp(dir, ".config.toml.tmp.*")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	if _, err := tmp.WriteString(content); err != nil {
		tmp.Close()
		_ = os.Remove(tmpPath)
		return err
	}
	if err := tmp.Chmod(0644); err != nil {
		tmp.Close()
		_ = os.Remove(tmpPath)
		return err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	if err := os.Rename(tmpPath, path); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return nil
}

// Config holds runtime configuration for the SysDeck server.
type Config struct {
	ListenAddr    string
	PAMService    string
	JWTSecret     []byte
	SessionTTL    time.Duration
	CookieSecure  bool
	TLSCert       string
	TLSKey        string
	TLSSelfSigned bool
}

// PrintUsage prints the SysDeck CLI help message.
func PrintUsage() {
	fmt.Printf(`SysDeck v%s - Linux Administration Web Console
Built by syn · https://syn606.wtf

Usage:
  sysdeck [flags]                   Start SysDeck server in the foreground
  sysdeck config [options]          Save settings to /etc/sysdeck/config.toml & restart
  sysdeck status                    Show systemd service status & active config
  sysdeck start | stop | restart    Control the sysdeck systemd service
  sysdeck logs [-f]                 View sysdeck service journal logs
  sysdeck version                   Print SysDeck version
  sysdeck help                      Show this help message

Server Flags:
  --config <path>                   Path to config.toml (default "/etc/sysdeck/config.toml")
  -p, --port <port>                 Port to listen on (e.g. 9090, 8080)
  --lan                             Expose on local Wi-Fi / LAN (0.0.0.0)
  --no-lan                          Restrict to localhost only (127.0.0.1) [default]
  --listen <addr>                   Full listen address (default "127.0.0.1:9090")
  --pam-service <name>              PAM service name (default "sysdeck")
  --tls-self-signed                 Serve HTTPS using an auto-generated certificate
  --tls-cert <path>                 Path to TLS certificate file (PEM)
  --tls-key <path>                  Path to TLS private key file (PEM)
  -v, --version                     Print version and exit
  -h, --help                        Show this help message

Service Config Options (requires sudo):
  sudo sysdeck config --port 8080 --lan       Serve on local Wi-Fi/LAN port 8080 (HTTPS)
  sudo sysdeck config --port 9090 --no-lan    Serve on 127.0.0.1:9090 only (no LAN/Wi-Fi)
  sudo sysdeck config --http                  Serve plain HTTP instead of self-signed HTTPS
`, Version)
}

// ResolveListenAddr computes a normalized host:port listen address from --listen, --port, --lan, and --no-lan.
func ResolveListenAddr(base string, port int, lan, noLan bool) (string, error) {
	if lan && noLan {
		return "", fmt.Errorf("cannot specify both --lan and --no-lan")
	}
	if port < 0 || port > 65535 {
		return "", fmt.Errorf("invalid port %d (must be 1..65535)", port)
	}

	host, basePort, err := net.SplitHostPort(strings.TrimSpace(base))
	if err != nil {
		basePort = "9090"
		host = ""
	}
	if basePort == "" {
		basePort = "9090"
	}
	if port > 0 {
		basePort = strconv.Itoa(port)
	}
	if noLan {
		host = "127.0.0.1"
	} else if lan {
		host = ""
	}
	return net.JoinHostPort(host, basePort), nil
}

// Load parses /etc/sysdeck/config.toml, environment variables, and CLI flags into Config.
func Load() *Config {
	cfgPath := envOrDefault("SYSDECK_CONFIG", DefaultConfigPath)
	// Pre-scan --config flag if provided before loading the file.
	for i, arg := range os.Args[1:] {
		if arg == "--config" && i+2 < len(os.Args) {
			cfgPath = os.Args[i+2]
		} else if v, ok := strings.CutPrefix(arg, "--config="); ok {
			cfgPath = v
		}
	}

	fc := DefaultFileConfig()
	if loaded, err := ReadTOML(cfgPath); err == nil {
		fc = loaded
	}
	baseListen, _ := ResolveListenAddr(fc.Listen, fc.Port, fc.LAN, !fc.LAN)

	cfg := &Config{
		ListenAddr:    envOrDefault("SYSDECK_LISTEN", baseListen),
		PAMService:    envOrDefault("SYSDECK_PAM_SERVICE", fc.PAMService),
		SessionTTL:    12 * time.Hour,
		CookieSecure:  fc.CookieSecure,
		TLSCert:       envOrDefault("SYSDECK_TLS_CERT", fc.TLSCert),
		TLSKey:        envOrDefault("SYSDECK_TLS_KEY", fc.TLSKey),
		TLSSelfSigned: fc.TLSSelfSigned,
	}
	if v := os.Getenv("SYSDECK_COOKIE_SECURE"); v != "" {
		cfg.CookieSecure = v == "true"
	}
	if v := os.Getenv("SYSDECK_TLS_SELF_SIGNED"); v != "" {
		cfg.TLSSelfSigned = v == "true"
	}

	var port int
	var lan, noLan, showVer bool
	var configFlag string

	flag.Usage = PrintUsage
	flag.StringVar(&configFlag, "config", cfgPath, "Path to config.toml")
	flag.StringVar(&cfg.ListenAddr, "listen", cfg.ListenAddr, "HTTP listen address")
	flag.IntVar(&port, "port", 0, "Port to listen on")
	flag.IntVar(&port, "p", 0, "Port to listen on (shorthand)")
	flag.BoolVar(&lan, "lan", false, "Listen on all interfaces (local Wi-Fi/LAN)")
	flag.BoolVar(&noLan, "no-lan", false, "Listen on 127.0.0.1 only (disable local Wi-Fi/LAN)")
	flag.StringVar(&cfg.PAMService, "pam-service", cfg.PAMService, "PAM service name")
	flag.StringVar(&cfg.TLSCert, "tls-cert", cfg.TLSCert, "Path to TLS certificate file (PEM)")
	flag.StringVar(&cfg.TLSKey, "tls-key", cfg.TLSKey, "Path to TLS private key file (PEM)")
	flag.BoolVar(&cfg.TLSSelfSigned, "tls-self-signed", cfg.TLSSelfSigned, "Serve HTTPS using an auto-generated self-signed certificate")
	flag.BoolVar(&showVer, "version", false, "Print version and exit")
	flag.BoolVar(&showVer, "v", false, "Print version and exit")
	flag.Parse()

	if showVer {
		fmt.Printf("SysDeck v%s\n", Version)
		os.Exit(0)
	}

	resolved, err := ResolveListenAddr(cfg.ListenAddr, port, lan, noLan)
	if err != nil {
		log.Fatalf("invalid listen configuration: %v", err)
	}
	cfg.ListenAddr = resolved

	if (cfg.TLSCert != "" && cfg.TLSKey != "") || cfg.TLSSelfSigned {
		if os.Getenv("SYSDECK_COOKIE_SECURE") != "false" {
			cfg.CookieSecure = true
		}
	} else if os.Getenv("SYSDECK_COOKIE_SECURE") == "" {
		cfg.CookieSecure = false
	}

	secret := os.Getenv("SYSDECK_JWT_SECRET")
	if secret == "" {
		buf := make([]byte, 32)
		if _, err := rand.Read(buf); err != nil {
			log.Fatalf("failed to generate random JWT secret: %v", err)
		}
		secret = hex.EncodeToString(buf)
	}
	cfg.JWTSecret = []byte(secret)

	return cfg
}

func envOrDefault(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
