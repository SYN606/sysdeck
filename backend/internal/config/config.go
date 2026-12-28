package config

import (
	"crypto/rand"
	"encoding/hex"
	"flag"
	"log"
	"os"
	"time"
)

// Config holds runtime configuration for the SysDeck server.
type Config struct {
	ListenAddr   string
	PAMService   string
	JWTSecret    []byte
	SessionTTL   time.Duration
	CookieSecure bool
}

// Load parses flags and environment variables into Config.
func Load() *Config {
	cfg := &Config{
		ListenAddr:   envOrDefault("SYSDECK_LISTEN", ":9090"),
		PAMService:   envOrDefault("SYSDECK_PAM_SERVICE", "sysdeck"),
		SessionTTL:   12 * time.Hour,
		CookieSecure: os.Getenv("SYSDECK_COOKIE_SECURE") == "true",
	}

	flag.StringVar(&cfg.ListenAddr, "listen", cfg.ListenAddr, "HTTP listen address")
	flag.StringVar(&cfg.PAMService, "pam-service", cfg.PAMService, "PAM service name")
	flag.Parse()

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
