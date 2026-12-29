package config

import (
	"crypto/rand"
	"encoding/hex"
	"flag"
	"log"
	"os"
	"time"
)

// Version is the semantic version of SysDeck (overridden at build time via -ldflags).
var Version = "0.5.0"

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

// Load parses flags and environment variables into Config.
func Load() *Config {
	cfg := &Config{
		ListenAddr:    envOrDefault("SYSDECK_LISTEN", ":9090"),
		PAMService:    envOrDefault("SYSDECK_PAM_SERVICE", "sysdeck"),
		SessionTTL:    12 * time.Hour,
		CookieSecure:  os.Getenv("SYSDECK_COOKIE_SECURE") == "true",
		TLSCert:       os.Getenv("SYSDECK_TLS_CERT"),
		TLSKey:        os.Getenv("SYSDECK_TLS_KEY"),
		TLSSelfSigned: os.Getenv("SYSDECK_TLS_SELF_SIGNED") == "true",
	}

	flag.StringVar(&cfg.ListenAddr, "listen", cfg.ListenAddr, "HTTP listen address")
	flag.StringVar(&cfg.PAMService, "pam-service", cfg.PAMService, "PAM service name")
	flag.StringVar(&cfg.TLSCert, "tls-cert", cfg.TLSCert, "Path to TLS certificate file (PEM)")
	flag.StringVar(&cfg.TLSKey, "tls-key", cfg.TLSKey, "Path to TLS private key file (PEM)")
	flag.BoolVar(&cfg.TLSSelfSigned, "tls-self-signed", cfg.TLSSelfSigned, "Serve HTTPS using an auto-generated self-signed certificate")
	flag.Parse()

	if (cfg.TLSCert != "" && cfg.TLSKey != "") || cfg.TLSSelfSigned {
		if os.Getenv("SYSDECK_COOKIE_SECURE") != "false" {
			cfg.CookieSecure = true
		}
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
