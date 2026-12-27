# Linux Dashboard (SysDeck)

A lightweight, Cockpit-inspired Linux administration dashboard built with **Go** and **React + TypeScript**.

## Features (Planned / In Progress)
- **PAM Authentication & Session Isolation:** Authenticate against Linux PAM (`/etc/pam.d`), issue HTTP-only signed JWT cookies, and spawn per-user PTY shells.
- **Interactive Web Terminal:** Full `xterm.js` terminal backed by a Linux PTY over WebSockets.
- **Live System Metrics:** Real-time CPU, RAM, swap, disk, network, and host telemetry.
- **File Manager:** Browse, view/edit, upload, download, and manage permissions.
- **Systemd & Journald:** Inspect and control `systemd` units and stream `journalctl` logs.

## Development (WSL2 Ubuntu)

### Prerequisites
```bash
sudo apt update && sudo apt install -y golang-go nodejs npm libpam0g-dev gcc make
```

### Run Backend & Frontend
```bash
make dev-backend
# In another terminal:
make dev-frontend
```

### Build Single Binary
```bash
make build
./bin/sysdeck
```
