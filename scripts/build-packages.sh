#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
BIN_PATH="$ROOT_DIR/bin/sysdeck"

VERSION="${SYSDECK_VERSION:-$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT_DIR/frontend/package.json" | head -n 1)}"
VERSION="${VERSION:-0.6.1}"
GO_ARCH="$(go env GOARCH 2>/dev/null || uname -m)"

case "$GO_ARCH" in
  x86_64|amd64)  DEB_ARCH="amd64"; RPM_ARCH="x86_64" ;;
  aarch64|arm64) DEB_ARCH="arm64"; RPM_ARCH="aarch64" ;;
  *) echo "Unsupported architecture: $GO_ARCH" >&2; exit 1 ;;
esac

echo "==> Ensuring SysDeck binary is up to date..."
SYSDECK_VERSION="$VERSION" bash "$ROOT_DIR/run.sh" --build-only

mkdir -p "$DIST_DIR"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

# ---------------------------------------------------------------------------
# Build .deb package (Debian / Ubuntu)
# ---------------------------------------------------------------------------
if command -v dpkg-deb >/dev/null 2>&1; then
  DEB_ROOT="$WORK_DIR/deb"
  mkdir -p \
    "$DEB_ROOT/DEBIAN" \
    "$DEB_ROOT/usr/bin" \
    "$DEB_ROOT/etc/pam.d" \
    "$DEB_ROOT/etc/sysdeck" \
    "$DEB_ROOT/lib/systemd/system" \
    "$DEB_ROOT/usr/share/sysdeck/plugins"

  install -m755 "$BIN_PATH" "$DEB_ROOT/usr/bin/sysdeck"
  install -m644 "$ROOT_DIR/deploy/pam/sysdeck" "$DEB_ROOT/etc/pam.d/sysdeck"
  cat > "$DEB_ROOT/etc/sysdeck/config.toml" <<'EOF'
# SysDeck Configuration
listen = "127.0.0.1:9090"
port = 9090
lan = false
pam_service = "sysdeck"
tls_self_signed = true
tls_cert = ""
tls_key = ""
cookie_secure = true
EOF
  chmod 644 "$DEB_ROOT/etc/sysdeck/config.toml"
  sed 's|/usr/local/bin/sysdeck|/usr/bin/sysdeck|g' \
    "$ROOT_DIR/deploy/systemd/sysdeck.service" > "$DEB_ROOT/lib/systemd/system/sysdeck.service"
  chmod 644 "$DEB_ROOT/lib/systemd/system/sysdeck.service"

  cat > "$DEB_ROOT/DEBIAN/conffiles" <<'EOF'
/etc/pam.d/sysdeck
/etc/sysdeck/config.toml
EOF

  cat > "$DEB_ROOT/DEBIAN/control" <<EOF
Package: sysdeck
Version: $VERSION
Section: admin
Priority: optional
Architecture: $DEB_ARCH
Maintainer: syn <https://syn606.wtf>
Depends: libpam0g
Description: Lightweight Linux administration web console
 Cockpit-inspired Linux system administration dashboard built with Go and React.
EOF

  cat > "$DEB_ROOT/DEBIAN/postinst" <<'EOF'
#!/bin/sh
set -e
# Clean up any prior manual install.sh binary/unit that would shadow the packaged /usr/bin/sysdeck
rm -f /usr/local/bin/sysdeck /etc/systemd/system/sysdeck.service
if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl daemon-reload || true
  systemctl enable sysdeck || true
  systemctl restart sysdeck || true
fi
EOF
  chmod 755 "$DEB_ROOT/DEBIAN/postinst"

  cat > "$DEB_ROOT/DEBIAN/prerm" <<'EOF'
#!/bin/sh
set -e
if [ "$1" = "remove" ] && command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl disable --now sysdeck || true
fi
EOF
  chmod 755 "$DEB_ROOT/DEBIAN/prerm"

  DEB_OUT="$DIST_DIR/sysdeck_${VERSION}_${DEB_ARCH}.deb"
  echo "==> Building .deb package ($DEB_ARCH)..."
  dpkg-deb --root-owner-group --build "$DEB_ROOT" "$DEB_OUT" >/dev/null
  echo "✓ Built $DEB_OUT"
else
  echo "Skipping .deb build (dpkg-deb not found)"
fi

# ---------------------------------------------------------------------------
# Build .rpm package (RHEL / Fedora / Rocky / Alma)
# ---------------------------------------------------------------------------
if command -v rpmbuild >/dev/null 2>&1; then
  RPM_TOP="$WORK_DIR/rpmbuild"
  mkdir -p "$RPM_TOP"/{BUILD,RPMS,SOURCES,SPECS,SRPMS}

  install -Dm755 "$BIN_PATH" "$RPM_TOP/SOURCES/sysdeck"
  sed 's|/usr/local/bin/sysdeck|/usr/bin/sysdeck|g' \
    "$ROOT_DIR/deploy/systemd/sysdeck.service" > "$RPM_TOP/SOURCES/sysdeck.service"
  cat > "$RPM_TOP/SOURCES/sysdeck.pam" <<'EOF'
#%PAM-1.0
auth       include      system-auth
account    include      system-auth
session    include      system-auth
EOF
  cat > "$RPM_TOP/SOURCES/config.toml" <<'EOF'
# SysDeck Configuration
listen = "127.0.0.1:9090"
port = 9090
lan = false
pam_service = "sysdeck"
tls_self_signed = true
tls_cert = ""
tls_key = ""
cookie_secure = true
EOF

  cat > "$RPM_TOP/SPECS/sysdeck.spec" <<EOF
%global source_date_epoch_from_changelog 0
Name:           sysdeck
Version:        $VERSION
Release:        1%{?dist}
Summary:        Lightweight Linux administration web console
License:        Apache-2.0
URL:            https://github.com/SYN606/sysdeck
Requires:       pam

%description
Cockpit-inspired Linux system administration dashboard built with Go and React.

%install
install -Dm755 %{_sourcedir}/sysdeck %{buildroot}/usr/bin/sysdeck
install -Dm644 %{_sourcedir}/sysdeck.pam %{buildroot}/etc/pam.d/sysdeck
install -Dm644 %{_sourcedir}/config.toml %{buildroot}/etc/sysdeck/config.toml
install -Dm644 %{_sourcedir}/sysdeck.service %{buildroot}/usr/lib/systemd/system/sysdeck.service
mkdir -p %{buildroot}/usr/share/sysdeck/plugins

%files
/usr/bin/sysdeck
%config(noreplace) /etc/pam.d/sysdeck
%config(noreplace) /etc/sysdeck/config.toml
/usr/lib/systemd/system/sysdeck.service
%dir /usr/share/sysdeck/plugins

%post
rm -f /usr/local/bin/sysdeck /etc/systemd/system/sysdeck.service
if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl daemon-reload >/dev/null 2>&1 || true
  systemctl enable sysdeck >/dev/null 2>&1 || true
  systemctl restart sysdeck >/dev/null 2>&1 || true
fi

%preun
if [ \$1 -eq 0 ] && command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl disable --now sysdeck >/dev/null 2>&1 || true
fi
EOF

  echo "==> Building .rpm package ($RPM_ARCH)..."
  RPM_LOG="$WORK_DIR/rpmbuild.log"
  if ! rpmbuild --quiet --define "_topdir $RPM_TOP" --target "$RPM_ARCH" -bb "$RPM_TOP/SPECS/sysdeck.spec" >"$RPM_LOG" 2>&1; then
    cat "$RPM_LOG" >&2
    exit 1
  fi
  RPM_BUILT="$(find "$RPM_TOP/RPMS" -name '*.rpm' | head -n 1)"
  if [ -n "$RPM_BUILT" ]; then
    RPM_OUT="$DIST_DIR/sysdeck-${VERSION}-1.${RPM_ARCH}.rpm"
    cp "$RPM_BUILT" "$RPM_OUT"
    echo "✓ Built $RPM_OUT"
  fi
else
  echo "Skipping .rpm build (rpmbuild not found; install rpm / rpm-build to enable)"
fi
