#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
FRONTEND_DIR="$ROOT_DIR/frontend"

echo "==> Checking prerequisites..."
if ! command -v go >/dev/null 2>&1; then
  echo "Error: 'go' is not installed. Install it first and re-run."
  exit 1
fi

if [ ! -f /usr/include/security/pam_appl.h ]; then
  echo "Error: libpam0g-dev headers not found (/usr/include/security/pam_appl.h)."
  echo "Run: sudo apt update && sudo apt install -y libpam0g-dev"
  exit 1
fi

if command -v bun >/dev/null 2>&1; then
  PKG_MGR="bun"
elif command -v npm >/dev/null 2>&1; then
  PKG_MGR="npm"
else
  echo "Error: neither 'bun' nor 'npm' was found in PATH."
  exit 1
fi

echo "==> Using package manager: $PKG_MGR"

echo "==> Building frontend..."
cd "$FRONTEND_DIR"
if [ ! -d node_modules ] || [ package.json -nt node_modules ]; then
  if [ "$PKG_MGR" = "bun" ]; then
    bun install
  else
    npm install
  fi
fi

if [ "$PKG_MGR" = "bun" ]; then
  bun run build
else
  npm run build
fi

rm -rf "$BACKEND_DIR/cmd/server/ui_dist"
cp -r "$FRONTEND_DIR/dist" "$BACKEND_DIR/cmd/server/ui_dist"

echo "==> Preparing Go backend..."
cd "$BACKEND_DIR"
if [ ! -f go.sum ]; then
  go mod tidy
fi

mkdir -p "$ROOT_DIR/bin"
CGO_ENABLED=1 go build -ldflags="-s -w" -o "$ROOT_DIR/bin/sysdeck" ./cmd/server

PAM_SERVICE="${SYSDECK_PAM_SERVICE:-sysdeck}"
if [ ! -f "/etc/pam.d/$PAM_SERVICE" ]; then
  echo "Note: /etc/pam.d/$PAM_SERVICE not found. Falling back to PAM service 'login' for local run."
  echo "To install the dedicated PAM config, run:"
  echo "  sudo cp $ROOT_DIR/deploy/pam/sysdeck /etc/pam.d/sysdeck"
  PAM_SERVICE="login"
fi

echo "==> Starting SysDeck on http://localhost:9090 (PAM service: $PAM_SERVICE)"
echo "Tip: Run with 'sudo ./bin/sysdeck' if you want to authenticate any Linux user and spawn per-user PTYs."
exec "$ROOT_DIR/bin/sysdeck" --listen ":9090" --pam-service "$PAM_SERVICE"
