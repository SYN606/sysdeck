# SysDeck `v0.5.0`

A lightweight, Cockpit-inspired Linux administration web console built with **Go** and **React + TypeScript + Tailwind CSS**, packaged into a single static binary with an embedded frontend.

## Features
- **PAM Authentication & Per-User Isolation:** Sign in with real Linux system accounts via `libpam`, HTTP-only signed JWT cookies, and top-navbar **Administrative (`sudo`)** elevation.
- **Overview & Telemetry:** Auto-detects Linux distribution (with official distro logo, brand theming, and dynamic browser tab favicon), hardware model, machine ID, kernel, uptime, last update, last login, live CPU & memory area graphs, root storage breakdown, and recent system logs.
- **Services (`systemd`):** Filter and sort running, stopped, failed, and autostart units, inspect unit relationships & journal logs in a resizable/fullscreen side panel, and create, edit, or delete custom units in `/etc/systemd/system`.
- **Logs (`journalctl` & Custom Watch Folders):** Browse System, Kernel, and Auth & Security journal streams, or configure custom log directories to inspect log files directly.
- **File Manager, Editor & Media Player:** Breadcrumbs + editable custom path bar, disk/partition & virtual disk sidebar, custom Places folders, multi-select, drag-and-drop upload, `.zip` archive compress/extract/download, custom right-click context menu, `chmod` Properties modal, cookie-persisted settings, syntax-highlighted CodeMirror editor (`FiraCode Nerd Font`, `Ctrl+S` save), and built-in audio/video player.
- **Interactive Web Terminal:** Full `xterm.js` shell over WebSockets backed by a per-user Linux PTY (`UID`/`GID`, `$HOME`, `$SHELL`) with FiraCode Nerd Font support and persistent font-size controls.
- **Networking (`nmcli`):** Live RX/TX throughput graphs, interface & connection management, static/DHCP IPv4 editor, Wi-Fi scanning, NIC Bonding, optional NIC Teaming (`teamd`), and Ubuntu Netplan `renderer: NetworkManager` configuration.
- **Firewall (`firewall-cmd`):** Zone-wise firewall management (create/delete zones, set default zone, add/remove interfaces, allowed services, TCP/UDP ports, and port forwarding) with automatic UFW conflict detection.
- **Users & Groups:** Inspect, create, edit, and delete Linux users and groups (with `/etc/shells` selection, quick role pills, resizable bottom editor, and optional personal group creation).
- **Security Hardening:** Per-IP token-bucket rate limiting, login/sudo brute-force lockout, `X-Frame-Options: DENY`, strict CSP, same-origin CSRF & WebSocket origin checks, and request body size caps.

## Quick Start

### 1. Install Prerequisites

#### Debian / Ubuntu (`apt`)
```bash
sudo apt update && sudo apt install -y golang-go libpam0g-dev gcc make
```

#### RHEL / Fedora / Rocky / AlmaLinux (`dnf`)
```bash
sudo dnf install -y golang pam-devel gcc make
```

#### Arch Linux / Manjaro (`pacman`)
```bash
sudo pacman -Syu --needed go pam base-devel
# Optional (for Networking, Teaming & Firewall pages):
sudo pacman -S --needed networkmanager libteam firewalld
```

> Also install **[Bun](https://bun.sh)** (`curl -fsSL https://bun.sh/install | bash`) or **Node.js / npm** for building the frontend.

### 2. Build, Install & Package

**One-step build & systemd install (Debian/Ubuntu, RHEL/Fedora, Arch):**
```bash
sudo ./install.sh --deps
```
To uninstall later: `sudo ./install.sh --uninstall`.

**Or build & run locally:**
```bash
./run.sh
```

**Build `.deb` / `.rpm` packages:**
```bash
./scripts/build-packages.sh
# Outputs dist/sysdeck_<version>_<arch>.deb and dist/sysdeck-<version>-1.<arch>.rpm
```

### 3. Serving Over LAN + Tailscale (HTTPS + Reboot Persistence)
The `systemd` unit (`deploy/systemd/sysdeck.service` and `.deb`/`.rpm` packages) runs SysDeck with `--listen :9090 --tls-self-signed` so LAN access works over `https://<local-ip>:9090` and survives reboots.

#### Debian / Ubuntu
```bash
# Install via .deb or install.sh with Tailscale Serve:
sudo apt install -y ./dist/sysdeck_*.deb
# OR: sudo ./install.sh --deps --tailscale

# Enable persistent Tailscale HTTPS proxy (if not passed --tailscale):
sudo tailscale serve --bg https+insecure://127.0.0.1:9090

# Allow port 9090 on LAN if ufw/firewalld is enabled:
sudo ufw allow 9090/tcp   # or: sudo firewall-cmd --add-port=9090/tcp --permanent && sudo firewall-cmd --reload
```

#### RHEL / Fedora / Rocky / AlmaLinux
```bash
# Install via .rpm or install.sh with Tailscale Serve:
sudo dnf install -y ./dist/sysdeck-*.rpm
# OR: sudo ./install.sh --deps --tailscale

# Enable persistent Tailscale HTTPS proxy (if not passed --tailscale):
sudo tailscale serve --bg https+insecure://127.0.0.1:9090

# Allow port 9090 on LAN in firewalld:
sudo firewall-cmd --add-port=9090/tcp --permanent && sudo firewall-cmd --reload
```

## Contributing
See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, code conventions, and pull request guidelines.

## License
Licensed under the [Apache License 2.0](LICENSE).
