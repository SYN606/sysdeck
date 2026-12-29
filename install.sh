#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN_SRC="$ROOT_DIR/bin/sysdeck"
BIN_DST="/usr/local/bin/sysdeck"
PAM_DST="/etc/pam.d/sysdeck"
UNIT_DST="/etc/systemd/system/sysdeck.service"
PLUGINS_DIR="/usr/share/sysdeck/plugins"

INSTALL_DEPS=0
NO_BUILD=0
UNINSTALL=0
ENABLE_SERVICE=1
ENABLE_TAILSCALE=0

usage() {
  cat <<EOF
Usage: sudo ./install.sh [options]

Options:
  --deps         Install distro build prerequisites (go, gcc, libpam-dev, bun)
  --no-build     Skip building bin/sysdeck (install existing binary)
  --no-enable    Install files without enabling/starting systemd service
  --tailscale    Configure persistent 'tailscale serve --bg https+insecure://127.0.0.1:9090'
  --uninstall    Stop service and remove SysDeck binary, PAM config, and unit file
  -h, --help     Show this help message
EOF
}

for arg in "$@"; do
  case "$arg" in
    --deps)      INSTALL_DEPS=1 ;;
    --no-build)  NO_BUILD=1 ;;
    --no-enable) ENABLE_SERVICE=0 ;;
    --tailscale) ENABLE_TAILSCALE=1 ;;
    --uninstall) UNINSTALL=1 ;;
    -h|--help)   usage; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; usage; exit 1 ;;
  esac
done

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run as root (e.g. sudo ./install.sh)" >&2
  exit 1
fi

detect_family() {
  if [ -r /etc/os-release ]; then
    # shellcheck disable=SC1091
    . /etc/os-release
    local ids="${ID:-} ${ID_LIKE:-}"
    case "$ids" in
      *debian*|*ubuntu*|*mint*|*pop*|*kali*) echo "debian"; return ;;
      *fedora*|*rhel*|*centos*|*rocky*|*almalinux*) echo "rhel"; return ;;
      *arch*|*manjaro*) echo "arch"; return ;;
    esac
  fi
  echo "unknown"
}

if [ "$UNINSTALL" -eq 1 ]; then
  echo "==> Stopping and removing SysDeck..."
  systemctl disable --now sysdeck 2>/dev/null || true
  rm -f "$BIN_DST" "$PAM_DST" "$UNIT_DST"
  systemctl daemon-reload 2>/dev/null || true
  echo "✓ SysDeck uninstalled."
  exit 0
fi

FAMILY="$(detect_family)"
echo "==> Detected distro family: $FAMILY"

if [ "$INSTALL_DEPS" -eq 1 ]; then
  echo "==> Installing prerequisites..."
  case "$FAMILY" in
    debian)
      apt-get update
      apt-get install -y golang-go libpam0g-dev gcc make curl unzip
      ;;
    rhel)
      dnf install -y golang pam-devel gcc make curl unzip
      ;;
    arch)
      pacman -Syu --needed --noconfirm go pam base-devel curl unzip
      ;;
    *)
      echo "Unsupported distro for --deps. Install Go, GCC, PAM dev headers, and Bun manually." >&2
      exit 1
      ;;
  esac

  TARGET_USER="${SUDO_USER:-root}"
  TARGET_HOME="$(getent passwd "$TARGET_USER" | cut -d: -f6 || echo "$HOME")"
  if [ ! -x "$TARGET_HOME/.bun/bin/bun" ] && ! command -v bun >/dev/null 2>&1 && ! command -v npm >/dev/null 2>&1; then
    echo "==> Installing Bun for $TARGET_USER..."
    su -s /bin/bash - "$TARGET_USER" -c 'curl -fsSL https://bun.sh/install | bash'
  fi
fi

if [ "$NO_BUILD" -eq 0 ]; then
  if [ ! -f "$ROOT_DIR/run.sh" ]; then
    echo "Error: $ROOT_DIR/run.sh not found." >&2
    exit 1
  fi
  chmod +x "$ROOT_DIR/run.sh" 2>/dev/null || true
  echo "==> Building SysDeck..."
  build_ok=0
  if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ]; then
    su -s /bin/bash - "$SUDO_USER" -c "cd '$ROOT_DIR' && bash ./run.sh --build-only" && build_ok=1 || build_ok=0
  else
    bash "$ROOT_DIR/run.sh" --build-only && build_ok=1 || build_ok=0
  fi
  if [ "$build_ok" -ne 1 ]; then
    echo "" >&2
    echo "Error: SysDeck build failed." >&2
    echo "Hint: If Go, GCC, PAM headers, or Bun/Node are missing, run: sudo ./install.sh --deps" >&2
    exit 1
  fi
fi

if [ ! -x "$BIN_SRC" ]; then
  echo "Error: $BIN_SRC not found. Run without --no-build first." >&2
  exit 1
fi

echo "==> Installing binary to $BIN_DST..."
install -Dm755 "$BIN_SRC" "$BIN_DST"

echo "==> Installing PAM configuration to $PAM_DST..."
case "$FAMILY" in
  rhel)
    cat > "$PAM_DST" <<'EOF'
#%PAM-1.0
auth       include      system-auth
account    include      system-auth
session    include      system-auth
EOF
    ;;
  arch)
    cat > "$PAM_DST" <<'EOF'
#%PAM-1.0
auth       include      system-login
account    include      system-login
session    include      system-login
EOF
    ;;
  *)
    install -Dm644 "$ROOT_DIR/deploy/pam/sysdeck" "$PAM_DST"
    ;;
esac

echo "==> Installing systemd unit to $UNIT_DST..."
install -Dm644 "$ROOT_DIR/deploy/systemd/sysdeck.service" "$UNIT_DST"
mkdir -p "$PLUGINS_DIR"

if [ "$ENABLE_SERVICE" -eq 1 ] && command -v systemctl >/dev/null 2>&1; then
  systemctl daemon-reload
  systemctl enable --now sysdeck
  echo "✓ SysDeck installed and running on https://0.0.0.0:9090 (systemctl status sysdeck)"
else
  echo "✓ SysDeck installed to $BIN_DST"
fi

if [ "$ENABLE_TAILSCALE" -eq 1 ]; then
  if command -v tailscale >/dev/null 2>&1; then
    tailscale serve --bg https+insecure://127.0.0.1:9090
    echo "✓ Tailscale Serve configured (persists across reboots)"
  else
    echo "Warning: 'tailscale' CLI not found; skipping Tailscale Serve setup." >&2
  fi
fi
