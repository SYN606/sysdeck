#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"
BIN_PATH="$ROOT_DIR/bin/sysdeck"

# Keep Go/CGo temp artifacts on fast native Linux /tmp (important on WSL2 /mnt/*)
export TMPDIR="${TMPDIR:-/tmp}"
export GOTMPDIR="${GOTMPDIR:-/tmp}"

# Ensure common user/system tool locations are available (e.g. under sudo or non-login shells)
export PATH="/usr/local/go/bin:$HOME/.bun/bin:$PATH"
if [ -n "${SUDO_USER:-}" ]; then
  SUDO_HOME="$(getent passwd "$SUDO_USER" | cut -d: -f6 || true)"
  if [ -n "$SUDO_HOME" ] && [ -d "$SUDO_HOME/.bun/bin" ]; then
    export PATH="$SUDO_HOME/.bun/bin:$PATH"
  fi
fi

# Colors (only when attached to a terminal)
if [ -t 1 ]; then
  C_BLUE='\033[1;34m'
  C_GREEN='\033[1;32m'
  C_YELLOW='\033[1;33m'
  C_RED='\033[1;31m'
  C_DIM='\033[2m'
  C_RESET='\033[0m'
else
  C_BLUE='' C_GREEN='' C_YELLOW='' C_RED='' C_DIM='' C_RESET=''
fi

log()  { printf "${C_BLUE}==>${C_RESET} %s\n" "$*"; }
ok()   { printf "${C_GREEN}✓${C_RESET} %s\n" "$*"; }
warn() { printf "${C_YELLOW}Note:${C_RESET} %s\n" "$*"; }
err()  { printf "${C_RED}Error:${C_RESET} %s\n" "$*" >&2; }

PORT="${SYSDECK_PORT:-9090}"
LISTEN_ADDR="${SYSDECK_LISTEN:-}"
PAM_SERVICE="${SYSDECK_PAM_SERVICE:-sysdeck}"
FORCE_REBUILD=0
BUILD_ONLY=0
RUN_TESTS=0
USE_SUDO=0

usage() {
  cat <<EOF
Usage: ./run.sh [options]

Options:
  -p, --port <port>   Port to listen on (default: 9090, or \$SYSDECK_PORT)
  -l, --listen <addr> Full listen address (default: :<port>)
  -s, --sudo          Launch the compiled binary with sudo (full user/system access)
  -r, --rebuild       Force a clean rebuild of frontend and backend
  -b, --build-only    Build frontend and backend without starting the server
  -t, --test          Run Go unit tests before building
  -h, --help          Show this help message
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    -p|--port)
      PORT="${2:?missing port value}"
      shift 2
      ;;
    -l|--listen)
      LISTEN_ADDR="${2:?missing listen address}"
      shift 2
      ;;
    -s|--sudo)
      USE_SUDO=1
      shift
      ;;
    -r|--rebuild)
      FORCE_REBUILD=1
      shift
      ;;
    -b|--build-only)
      BUILD_ONLY=1
      shift
      ;;
    -t|--test)
      RUN_TESTS=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      err "Unknown option: $1"
      usage
      exit 1
      ;;
  esac
done

[ -z "$LISTEN_ADDR" ] && LISTEN_ADDR=":$PORT"

detect_distro_hint() {
  local pkg="$1"
  if command -v apt-get >/dev/null 2>&1; then
    case "$pkg" in
      pam) echo "sudo apt update && sudo apt install -y libpam0g-dev gcc" ;;
      go)  echo "Install Go 1.22+ from https://go.dev/dl/ or: sudo apt install -y golang-go" ;;
    esac
  elif command -v dnf >/dev/null 2>&1; then
    case "$pkg" in
      pam) echo "sudo dnf install -y pam-devel gcc" ;;
      go)  echo "sudo dnf install -y golang" ;;
    esac
  elif command -v pacman >/dev/null 2>&1; then
    case "$pkg" in
      pam) echo "sudo pacman -S --needed pam base-devel" ;;
      go)  echo "sudo pacman -S --needed go" ;;
    esac
  else
    case "$pkg" in
      pam) echo "Install PAM development headers and gcc using your distro package manager." ;;
      go)  echo "Install Go 1.22+ from https://go.dev/dl/" ;;
    esac
  fi
}

log "Checking prerequisites..."
if ! command -v go >/dev/null 2>&1; then
  err "'go' is not installed."
  echo "  $(detect_distro_hint go)"
  exit 1
fi

if ! command -v gcc >/dev/null 2>&1 && ! command -v cc >/dev/null 2>&1; then
  err "C compiler ('gcc' or 'cc') not found (required for CGo PAM support)."
  echo "  $(detect_distro_hint pam)"
  exit 1
fi

if [ ! -f /usr/include/security/pam_appl.h ]; then
  err "PAM development headers not found (/usr/include/security/pam_appl.h)."
  echo "  $(detect_distro_hint pam)"
  exit 1
fi

if command -v bun >/dev/null 2>&1; then
  PKG_MGR="bun"
elif command -v npm >/dev/null 2>&1; then
  PKG_MGR="npm"
else
  err "Neither 'bun' nor 'npm' was found in PATH."
  echo "  Install Bun: curl -fsSL https://bun.sh/install | bash"
  exit 1
fi
ok "Prerequisites ready (go: $(go version | awk '{print $3}'), js: $PKG_MGR)"

# Determine whether frontend rebuild is needed
NEED_FRONTEND_BUILD=0
DIST_INDEX="$FRONTEND_DIR/dist/index.html"
UI_EMBED_INDEX="$BACKEND_DIR/cmd/server/ui_dist/index.html"

if [ "$FORCE_REBUILD" -eq 1 ] || [ ! -f "$DIST_INDEX" ] || [ ! -f "$UI_EMBED_INDEX" ]; then
  NEED_FRONTEND_BUILD=1
elif [ -n "$(find "$FRONTEND_DIR/src" "$FRONTEND_DIR/index.html" "$FRONTEND_DIR/package.json" -newer "$DIST_INDEX" 2>/dev/null | head -n 1)" ]; then
  NEED_FRONTEND_BUILD=1
fi

if [ "$NEED_FRONTEND_BUILD" -eq 1 ]; then
  log "Building frontend ($PKG_MGR)..."
  cd "$FRONTEND_DIR"
  if [ ! -d node_modules ] || [ package.json -nt node_modules ]; then
    "$PKG_MGR" install
  fi
  "$PKG_MGR" run typecheck &
  PID_TSC=$!
  "$PKG_MGR" run build:vite &
  PID_VITE=$!
  wait "$PID_TSC"
  wait "$PID_VITE"

  mkdir -p "$BACKEND_DIR/cmd/server/ui_dist"
  if command -v rsync >/dev/null 2>&1; then
    rsync -a --delete "$FRONTEND_DIR/dist/" "$BACKEND_DIR/cmd/server/ui_dist/"
  else
    rm -rf "$BACKEND_DIR/cmd/server/ui_dist"
    cp -r "$FRONTEND_DIR/dist" "$BACKEND_DIR/cmd/server/ui_dist"
  fi
  ok "Frontend built and synced to backend/cmd/server/ui_dist"
else
  ok "Frontend up to date (use --rebuild to force)"
fi

cd "$BACKEND_DIR"
if [ ! -f go.sum ]; then
  log "Downloading Go dependencies..."
  go mod tidy
fi

if [ "$RUN_TESTS" -eq 1 ]; then
  log "Running Go unit tests..."
  CGO_ENABLED=1 go test ./...
  ok "All Go tests passed"
fi

# Determine whether backend rebuild is needed
NEED_BACKEND_BUILD=0
if [ "$FORCE_REBUILD" -eq 1 ] || [ ! -x "$BIN_PATH" ]; then
  NEED_BACKEND_BUILD=1
elif [ "$FRONTEND_DIR/dist/index.html" -nt "$BIN_PATH" ] || [ -n "$(find "$BACKEND_DIR" -name '*.go' -newer "$BIN_PATH" 2>/dev/null | head -n 1)" ]; then
  NEED_BACKEND_BUILD=1
fi

if [ "$NEED_BACKEND_BUILD" -eq 1 ]; then
  log "Building Go backend..."
  mkdir -p "$ROOT_DIR/bin"
  APP_VERSION="${SYSDECK_VERSION:-$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$FRONTEND_DIR/package.json" | head -n 1)}"
  APP_VERSION="${APP_VERSION:-0.5.0}"
  CGO_ENABLED=1 go build -ldflags="-s -w -X github.com/user/sysdeck/internal/config.Version=$APP_VERSION" -o "$BIN_PATH" ./cmd/server
  ok "Built $BIN_PATH (v$APP_VERSION)"
else
  ok "Backend binary up to date (use --rebuild to force)"
fi

if [ "$BUILD_ONLY" -eq 1 ]; then
  ok "Build complete (--build-only)."
  exit 0
fi

if [ ! -f "/etc/pam.d/$PAM_SERVICE" ]; then
  warn "/etc/pam.d/$PAM_SERVICE not found. Falling back to PAM service 'login'."
  if [ -f "$ROOT_DIR/deploy/pam/sysdeck" ]; then
    echo "  To install the dedicated PAM config: sudo cp $ROOT_DIR/deploy/pam/sysdeck /etc/pam.d/sysdeck"
  fi
  PAM_SERVICE="login"
fi

LAN_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
log "Starting SysDeck (PAM service: $PAM_SERVICE)"
printf "  ${C_GREEN}Local:${C_RESET}   http://localhost:%s\n" "$PORT"
if [ -n "$LAN_IP" ]; then
  printf "  ${C_GREEN}Network:${C_RESET} http://%s:%s\n" "$LAN_IP" "$PORT"
fi

if [ "$USE_SUDO" -eq 1 ] && [ "$(id -u)" -ne 0 ]; then
  exec sudo "$BIN_PATH" --listen "$LISTEN_ADDR" --pam-service "$PAM_SERVICE"
fi

if [ "$(id -u)" -ne 0 ]; then
  printf "  ${C_DIM}Tip: Run './run.sh --sudo' for full user/firewall/network admin privileges.${C_RESET}\n"
fi

exec "$BIN_PATH" --listen "$LISTEN_ADDR" --pam-service "$PAM_SERVICE"
