# SysDeck

A lightweight, Cockpit-inspired Linux administration web console built with **Go** and **React + TypeScript + Tailwind CSS**, packaged into a single static binary with an embedded frontend.

## Features
- **PAM Authentication & Per-User Isolation:** Sign in with real Linux system accounts via `libpam`, HTTP-only signed JWT cookies, and top-navbar **Administrative (`sudo`)** elevation.
- **Overview & Telemetry:** Auto-detects Linux distribution (with official distro logo & dynamic browser tab favicon), kernel, uptime, last update, last login, live CPU & memory area graphs, root storage breakdown, and recent system logs (`journald` / `syslog` / `dmesg`).
- **Native-Style File Manager & Editor:** Clickable breadcrumbs + editable custom path bar, multi-select, drag-and-drop multi-file upload, file/folder `.zip` download, compress & extract `.zip` archives, custom right-click context menu, interactive `chmod` Properties modal, hidden files toggle, disk usage status bar, and a built-in text editor (`Ctrl+S` save).
- **Interactive Web Terminal:** Full `xterm.js` shell over WebSockets backed by a per-user Linux PTY (`UID`/`GID`, `$HOME`, `$SHELL`), FiraCode Nerd Font support, and persistent font-size controls.
- **Networking (`nmcli`):** Manage interfaces, saved connections, and Wi-Fi networks, with automatic setup guidance and Ubuntu Netplan `renderer: NetworkManager` configuration.
- **Firewall (`firewall-cmd`):** Manage default zones, interfaces, allowed services, and open TCP/UDP ports, with automatic UFW conflict detection.
- **Users & Groups:** Inspect, create, edit, and delete Linux users and groups (with installed `/etc/shells` selection, quick role pills, and optional personal group creation).
- **Security Hardening:** Per-IP token-bucket rate limiting, login/sudo brute-force lockout, `X-Frame-Options: DENY`, strict CSP, same-origin CSRF & WebSocket origin checks, and request body size caps.

## Quick Start

### 1. Install Prerequisites

#### Debian / Ubuntu (apt)
```bash
sudo apt update && sudo apt install -y golang-go libpam0g-dev gcc make
# Optional (for Networking & Firewall pages):
sudo apt install -y network-manager firewalld
```

#### RHEL / Fedora / Rocky / AlmaLinux (dnf)
```bash
sudo dnf install -y golang pam-devel gcc make
# Optional (if not already installed):
sudo dnf install -y NetworkManager firewalld
```

#### Arch Linux / Manjaro (pacman)
```bash
sudo pacman -Syu --needed go pam base-devel
# Optional (for Networking & Firewall pages):
sudo pacman -S --needed networkmanager firewalld
```

> Also install **[Bun](https://bun.sh)** (`curl -fsSL https://bun.sh/install | bash`) or **Node.js / npm** for building the frontend.

### 2. Build & Run
```bash
./run.sh
```
For full multi-user PAM authentication, per-user PTY spawning, and root system management (`useradd`/`usermod`, `/etc/netplan`, `firewall-cmd`), run the compiled binary with `sudo`:
```bash
sudo ./bin/sysdeck --listen :9090 --pam-service login
```
Or install the included PAM & `systemd` unit files from `deploy/`:
```bash
sudo cp deploy/pam/sysdeck /etc/pam.d/sysdeck
sudo cp bin/sysdeck /usr/local/bin/sysdeck
sudo cp deploy/systemd/sysdeck.service /etc/systemd/system/
sudo systemctl enable --now sysdeck
```

## License
Licensed under the [Apache License 2.0](LICENSE).
