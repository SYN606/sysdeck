package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"errors"
	"flag"
	"fmt"
	"log"
	"math/big"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/user/sysdeck/internal/config"
	"github.com/user/sysdeck/internal/server"
)

func generateSelfSignedCert() (tls.Certificate, error) {
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return tls.Certificate{}, err
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	if err != nil {
		return tls.Certificate{}, err
	}
	tmpl := x509.Certificate{
		SerialNumber: serial,
		Subject:      pkix.Name{CommonName: "sysdeck"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(365 * 24 * time.Hour),
		KeyUsage:     x509.KeyUsageKeyEncipherment | x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		DNSNames:     []string{"localhost"},
		IPAddresses:  []net.IP{net.ParseIP("127.0.0.1"), net.ParseIP("::1")},
	}
	der, err := x509.CreateCertificate(rand.Reader, &tmpl, &tmpl, &priv.PublicKey, priv)
	if err != nil {
		return tls.Certificate{}, err
	}
	return tls.Certificate{
		Certificate: [][]byte{der},
		PrivateKey:  priv,
	}, nil
}

func runSystemctlAction(action string) {
	if os.Geteuid() != 0 {
		log.Fatalf("sysdeck %s must be run as root (use: sudo sysdeck %s)", action, action)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if out, err := exec.CommandContext(ctx, "systemctl", action, "sysdeck").CombinedOutput(); err != nil {
		msg := strings.TrimSpace(string(out))
		if msg == "" {
			msg = err.Error()
		}
		log.Fatalf("failed to %s sysdeck service: %s", action, msg)
	}
	fmt.Printf("✓ sysdeck service %sed\n", action)
}

func runLogsSubcommand(args []string) {
	follow := len(args) > 0 && (args[0] == "-f" || args[0] == "--follow")
	jArgs := []string{"-u", "sysdeck", "-n", "40", "--no-pager"}
	if follow {
		jArgs = []string{"-u", "sysdeck", "-n", "40", "-f"}
	}
	cmd := exec.Command("journalctl", jArgs...)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if err := cmd.Run(); err != nil {
		log.Fatalf("failed to read sysdeck logs: %v", err)
	}
}

func handleSubcommand(args []string) bool {
	if len(args) == 0 {
		return false
	}
	switch args[0] {
	case "help":
		config.PrintUsage()
		return true
	case "version":
		fmt.Printf("SysDeck v%s\n", config.Version)
		return true
	case "status":
		if fc, err := config.ReadTOML(config.DefaultConfigPath); err == nil {
			scheme := "http"
			if fc.TLSSelfSigned || (fc.TLSCert != "" && fc.TLSKey != "") {
				scheme = "https"
			}
			host := "127.0.0.1"
			if fc.LAN {
				host = "<local-ip>"
			}
			fmt.Printf("Config (%s): %s://%s:%d (LAN/Wi-Fi: %t, PAM: %s)\n\n",
				config.DefaultConfigPath, scheme, host, fc.Port, fc.LAN, fc.PAMService)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		out, err := exec.CommandContext(ctx, "systemctl", "status", "sysdeck", "--no-pager").CombinedOutput()
		fmt.Print(string(out))
		if err != nil {
			os.Exit(1)
		}
		return true
	case "start", "stop", "restart":
		runSystemctlAction(args[0])
		return true
	case "logs":
		runLogsSubcommand(args[1:])
		return true
	case "config":
		runConfigSubcommand(args[1:])
		return true
	default:
		if !strings.HasPrefix(args[0], "-") {
			fmt.Fprintf(os.Stderr, "Unknown command: %q\n\n", args[0])
			config.PrintUsage()
			os.Exit(1)
		}
		return false
	}
}

func runConfigSubcommand(args []string) {
	fs := flag.NewFlagSet("config", flag.ExitOnError)
	var port int
	var lan, noLan, useHTTP, useHTTPS bool
	var pamSvc, cfgPath string

	fs.StringVar(&cfgPath, "config", config.DefaultConfigPath, "Config file path")
	fs.IntVar(&port, "port", 0, "Serving port (1..65535)")
	fs.IntVar(&port, "p", 0, "Serving port (shorthand)")
	fs.BoolVar(&lan, "lan", false, "Allow access on local Wi-Fi / LAN (0.0.0.0)")
	fs.BoolVar(&noLan, "no-lan", false, "Restrict to localhost only (127.0.0.1)")
	fs.BoolVar(&useHTTPS, "https", false, "Serve HTTPS with self-signed certificate")
	fs.BoolVar(&useHTTP, "http", false, "Serve plain HTTP instead of HTTPS")
	fs.StringVar(&pamSvc, "pam-service", "", "Optional PAM service override")
	fs.Usage = func() {
		fmt.Println("Usage: sudo sysdeck config [--port <port>] [--lan | --no-lan] [--https | --http] [--pam-service <name>]")
		fs.PrintDefaults()
	}
	_ = fs.Parse(args)

	if os.Geteuid() != 0 {
		log.Fatal("sysdeck config must be run as root (use: sudo sysdeck config ...)")
	}

	fc, err := config.ReadTOML(cfgPath)
	if err != nil {
		fc = config.DefaultFileConfig()
	}

	if port < 0 || port > 65535 {
		log.Fatalf("invalid port %d (must be 1..65535)", port)
	}
	if port > 0 {
		fc.Port = port
	}
	if lan && noLan {
		log.Fatal("cannot specify both --lan and --no-lan")
	}
	if lan {
		fc.LAN = true
	} else if noLan {
		fc.LAN = false
	}
	if useHTTPS && useHTTP {
		log.Fatal("cannot specify both --https and --http")
	}
	if useHTTPS {
		fc.TLSSelfSigned = true
		fc.CookieSecure = true
	} else if useHTTP {
		fc.TLSSelfSigned = false
		fc.CookieSecure = false
	}
	if strings.TrimSpace(pamSvc) != "" {
		fc.PAMService = strings.TrimSpace(pamSvc)
	}

	addr, err := config.ResolveListenAddr(fc.Listen, fc.Port, fc.LAN, !fc.LAN)
	if err != nil {
		log.Fatalf("invalid options: %v", err)
	}
	fc.Listen = addr

	if err := config.WriteTOML(cfgPath, fc); err != nil {
		log.Fatalf("failed to write %s: %v", cfgPath, err)
	}
	fmt.Printf("✓ Saved configuration to %s\n", cfgPath)

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if exec.CommandContext(ctx, "systemctl", "is-active", "--quiet", "sysdeck").Run() == nil {
		if out, err := exec.CommandContext(ctx, "systemctl", "restart", "sysdeck").CombinedOutput(); err != nil {
			log.Fatalf("systemctl restart sysdeck failed: %s", strings.TrimSpace(string(out)))
		}
		fmt.Println("✓ Restarted sysdeck service")
	}

	scheme := "http"
	if fc.TLSSelfSigned || (fc.TLSCert != "" && fc.TLSKey != "") {
		scheme = "https"
	}
	hostDisplay := "<local-ip>"
	if !fc.LAN {
		hostDisplay = "127.0.0.1"
	}
	fmt.Printf("  Serving at %s://%s:%d (LAN/Wi-Fi: %t)\n", scheme, hostDisplay, fc.Port, fc.LAN)
}

func main() {
	if handleSubcommand(os.Args[1:]) {
		return
	}
	cfg := config.Load()
	router, cleanup := server.NewRouter(cfg, getUIFS())
	defer cleanup()

	srv := &http.Server{
		Addr:              cfg.ListenAddr,
		Handler:           router,
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 20, // 1 MB
	}
	srv.RegisterOnShutdown(cleanup)

	if cfg.TLSSelfSigned && (cfg.TLSCert == "" || cfg.TLSKey == "") {
		cert, err := generateSelfSignedCert()
		if err != nil {
			log.Fatalf("failed to generate self-signed TLS certificate: %v", err)
		}
		srv.TLSConfig = &tls.Config{
			MinVersion:   tls.VersionTLS12,
			Certificates: []tls.Certificate{cert},
		}
	}

	ln, err := net.Listen("tcp", cfg.ListenAddr)
	if err != nil {
		if errors.Is(err, syscall.EADDRINUSE) {
			if exec.Command("systemctl", "is-active", "--quiet", "sysdeck").Run() == nil {
				fmt.Fprintf(os.Stderr, "SysDeck service is already running on %s.\n"+
					"  View status: sysdeck status\n"+
					"  Change port: sudo sysdeck config --port <new-port>\n"+
					"  Run another: sysdeck --port <new-port>\n", cfg.ListenAddr)
				os.Exit(1)
			}
			fmt.Fprintf(os.Stderr, "Port %s is already in use by another process.\n"+
				"  Try another port: sysdeck --port 9091\n", cfg.ListenAddr)
			os.Exit(1)
		}
		log.Fatalf("failed to listen on %s: %v", cfg.ListenAddr, err)
	}

	go func() {
		var err error
		if cfg.TLSCert != "" && cfg.TLSKey != "" {
			log.Printf("SysDeck listening on https://%s (PAM service: %s)", cfg.ListenAddr, cfg.PAMService)
			err = srv.ServeTLS(ln, cfg.TLSCert, cfg.TLSKey)
		} else if cfg.TLSSelfSigned {
			log.Printf("SysDeck listening on https://%s (self-signed TLS, PAM service: %s)", cfg.ListenAddr, cfg.PAMService)
			err = srv.ServeTLS(ln, "", "")
		} else {
			log.Printf("SysDeck listening on %s (PAM service: %s)", cfg.ListenAddr, cfg.PAMService)
			err = srv.Serve(ln)
		}
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
}
