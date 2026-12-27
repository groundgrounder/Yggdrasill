#!/usr/bin/env bash
set -euo pipefail

APP_ID="dev.groundgrounder.yggdrasill_client"
HOMEPAGE="https://github.com/groundgrounder/Yggdrasill"

usage() {
  cat <<'EOF'
Usage: package-linux.sh --version <semver> --bundle-dir <path> --out-dir <path> --name-prefix <prefix> [options]

Options:
  --version <semver>      Application version (e.g. 1.0.0 or 1.0.1-rc.1)
  --bundle-dir <path>     Path to Flutter Linux release bundle directory
  --out-dir <path>        Output directory for generated archives/packages
  --name-prefix <prefix>  Output filename prefix (e.g. Yggdrasill-1.0.0-linux-x64)
  --arch <x64|arm64>      Target architecture: x64 or arm64 (accepts x86_64/amd64/aarch64; defaults to host uname -m)
  --formats <list>        Comma-separated formats: tar,deb,rpm (default: tar,deb,rpm)
  --stage-dir <dir>       Persist staged install tree, DEBIAN metadata, and RPM spec into <dir>
  --repo-root <path>      Repository root directory (defaults to script ancestor)
  -h, --help              Show this help message
EOF
}

VERSION=""
BUNDLE_DIR=""
OUT_DIR=""
NAME_PREFIX=""
ARCH=""
ARCH_SPECIFIED=0
FORMATS="tar,deb,rpm"
STAGE_DIR=""
REPO_ROOT=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --version)
      [ "$#" -ge 2 ] || { echo "Missing value for --version" >&2; exit 2; }
      VERSION="$2"
      shift 2
      ;;
    --bundle-dir)
      [ "$#" -ge 2 ] || { echo "Missing value for --bundle-dir" >&2; exit 2; }
      BUNDLE_DIR="$2"
      shift 2
      ;;
    --out-dir)
      [ "$#" -ge 2 ] || { echo "Missing value for --out-dir" >&2; exit 2; }
      OUT_DIR="$2"
      shift 2
      ;;
    --name-prefix)
      [ "$#" -ge 2 ] || { echo "Missing value for --name-prefix" >&2; exit 2; }
      NAME_PREFIX="$2"
      shift 2
      ;;
    --arch)
      [ "$#" -ge 2 ] || { echo "Missing value for --arch" >&2; exit 2; }
      ARCH="$2"
      ARCH_SPECIFIED=1
      shift 2
      ;;
    --formats)
      [ "$#" -ge 2 ] || { echo "Missing value for --formats" >&2; exit 2; }
      FORMATS="$2"
      shift 2
      ;;
    --stage-dir)
      [ "$#" -ge 2 ] || { echo "Missing value for --stage-dir" >&2; exit 2; }
      STAGE_DIR="$2"
      shift 2
      ;;
    --repo-root)
      [ "$#" -ge 2 ] || { echo "Missing value for --repo-root" >&2; exit 2; }
      REPO_ROOT="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [ -z "$VERSION" ] || [ -z "$BUNDLE_DIR" ] || [ -z "$OUT_DIR" ] || [ -z "$NAME_PREFIX" ]; then
  echo "ERROR: --version, --bundle-dir, --out-dir, and --name-prefix are required" >&2
  usage >&2
  exit 2
fi

if ! printf '%s' "$VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+([~-][0-9A-Za-z.-]+)?$'; then
  echo "ERROR: Invalid --version '$VERSION'" >&2
  exit 2
fi

normalize_arch() {
  case "$1" in
    x64|x86_64|amd64) printf 'x64\n' ;;
    arm64|aarch64) printf 'arm64\n' ;;
    *) return 1 ;;
  esac
}

if [ "$ARCH_SPECIFIED" -eq 1 ]; then
  if ! NORM_ARCH="$(normalize_arch "$ARCH")"; then
    echo "ERROR: Invalid --arch '$ARCH' (allowed: x64, arm64, x86_64, amd64, aarch64)" >&2
    exit 2
  fi
else
  HOST_UNAME_M="$(uname -m)"
  if ! NORM_ARCH="$(normalize_arch "$HOST_UNAME_M")"; then
    echo "ERROR: Unsupported host architecture '$HOST_UNAME_M'; pass --arch <x64|arm64>" >&2
    exit 1
  fi
fi

case "$NORM_ARCH" in
  x64)
    DEB_ARCH="amd64"
    RPM_ARCH="x86_64"
    ;;
  arm64)
    DEB_ARCH="arm64"
    RPM_ARCH="aarch64"
    ;;
esac

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -z "$REPO_ROOT" ]; then
  REPO_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
else
  REPO_ROOT="$(cd "$REPO_ROOT" && pwd)"
fi

if [ ! -d "$BUNDLE_DIR" ]; then
  echo "ERROR: Bundle directory does not exist: $BUNDLE_DIR" >&2
  exit 1
fi
BUNDLE_DIR="$(cd "$BUNDLE_DIR" && pwd)"

# Pre-flight bundle integrity checks
if [ ! -f "$BUNDLE_DIR/yggdrasill_client" ]; then
  echo "ERROR: Missing Flutter Linux executable: $BUNDLE_DIR/yggdrasill_client" >&2
  exit 1
fi
if [ ! -f "$BUNDLE_DIR/lib/libygg_rust_core.so" ]; then
  echo "ERROR: Missing Rust core library: $BUNDLE_DIR/lib/libygg_rust_core.so" >&2
  exit 1
fi
if [ ! -d "$BUNDLE_DIR/data/flutter_assets" ]; then
  echo "ERROR: Missing Flutter assets directory: $BUNDLE_DIR/data/flutter_assets" >&2
  exit 1
fi

DESKTOP_TEMPLATE="$REPO_ROOT/client/linux/packaging/${APP_ID}.desktop"
ICON_DIR="$REPO_ROOT/client/linux/packaging/icons"
LICENSE_FILE="$REPO_ROOT/LICENSE"
NOTICE_FILE="$REPO_ROOT/NOTICE"

for required_file in \
  "$DESKTOP_TEMPLATE" \
  "$ICON_DIR/app_icon_128.png" \
  "$ICON_DIR/app_icon_256.png" \
  "$ICON_DIR/app_icon_512.png" \
  "$LICENSE_FILE" \
  "$NOTICE_FILE"; do
  if [ ! -f "$required_file" ]; then
    echo "ERROR: Required packaging asset not found: $required_file" >&2
    exit 1
  fi
done

WANT_TAR=0
WANT_DEB=0
WANT_RPM=0
IFS=',' read -r -a FORMAT_LIST <<< "$FORMATS"
for fmt in "${FORMAT_LIST[@]}"; do
  case "$fmt" in
    tar) WANT_TAR=1 ;;
    deb) WANT_DEB=1 ;;
    rpm) WANT_RPM=1 ;;
    *)
      echo "ERROR: Unsupported format '$fmt' (allowed: tar,deb,rpm)" >&2
      exit 2
      ;;
  esac
done

mkdir -p "$OUT_DIR"
OUT_DIR="$(cd "$OUT_DIR" && pwd)"

OWNED_STAGE=0
if [ -z "$STAGE_DIR" ]; then
  STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/ygg-linux-pkg.XXXXXX")"
  OWNED_STAGE=1
else
  mkdir -p "$STAGE_DIR"
  STAGE_DIR="$(cd "$STAGE_DIR" && pwd)"
fi

cleanup() {
  if [ "$OWNED_STAGE" -eq 1 ] && [ -n "$STAGE_DIR" ] && [ -d "$STAGE_DIR" ]; then
    rm -rf "$STAGE_DIR"
  fi
}
trap cleanup EXIT

# Map pre-release hyphens safely for both Debian and RPM version comparison
PKG_VERSION="$(printf '%s' "$VERSION" | tr '-' '~')"

COMMON_ROOT="$STAGE_DIR/root"
DEB_STAGE="$STAGE_DIR/deb"
RPM_TOPDIR="$STAGE_DIR/rpm"
TAR_STAGE="$STAGE_DIR/tar"

rm -rf "$COMMON_ROOT" "$DEB_STAGE" "$RPM_TOPDIR" "$TAR_STAGE"
mkdir -p \
  "$COMMON_ROOT/opt/yggdrasill" \
  "$COMMON_ROOT/usr/bin" \
  "$COMMON_ROOT/usr/share/applications" \
  "$COMMON_ROOT/usr/share/doc/yggdrasill" \
  "$DEB_STAGE/DEBIAN" \
  "$RPM_TOPDIR/BUILD" \
  "$RPM_TOPDIR/BUILDROOT" \
  "$RPM_TOPDIR/RPMS" \
  "$RPM_TOPDIR/SOURCES" \
  "$RPM_TOPDIR/SPECS" \
  "$RPM_TOPDIR/SRPMS"

# 1. Populate common install layout (/opt/yggdrasill, /usr/bin/yggdrasill, .desktop, icons, docs)
cp -a "$BUNDLE_DIR/." "$COMMON_ROOT/opt/yggdrasill/"
chmod 0755 "$COMMON_ROOT/opt/yggdrasill/yggdrasill_client"
if [ -f "$BUNDLE_DIR/yggdrasill-mcp" ]; then
  chmod 0755 "$COMMON_ROOT/opt/yggdrasill/yggdrasill-mcp"
fi

cat > "$COMMON_ROOT/usr/bin/yggdrasill" <<'EOF'
#!/usr/bin/env sh
set -eu
export LD_LIBRARY_PATH="/opt/yggdrasill/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
exec /opt/yggdrasill/yggdrasill_client "$@"
EOF
chmod 0755 "$COMMON_ROOT/usr/bin/yggdrasill"

install -Dm0644 \
  "$DESKTOP_TEMPLATE" \
  "$COMMON_ROOT/usr/share/applications/${APP_ID}.desktop"

for size in 128 256 512; do
  mkdir -p "$COMMON_ROOT/usr/share/icons/hicolor/${size}x${size}/apps"
  install -m0644 \
    "$ICON_DIR/app_icon_${size}.png" \
    "$COMMON_ROOT/usr/share/icons/hicolor/${size}x${size}/apps/${APP_ID}.png"
done

install -Dm0644 "$LICENSE_FILE" "$COMMON_ROOT/usr/share/doc/yggdrasill/LICENSE"
install -Dm0644 "$NOTICE_FILE" "$COMMON_ROOT/usr/share/doc/yggdrasill/NOTICE"

# 2. Materialize Debian staging tree and control/maintainer scripts
cp -a "$COMMON_ROOT/." "$DEB_STAGE/"
INSTALLED_SIZE_KB="$(du -sk "$COMMON_ROOT" | awk '{print $1}')"

cat > "$DEB_STAGE/DEBIAN/control" <<EOF
Package: yggdrasill
Version: ${PKG_VERSION}
Architecture: ${DEB_ARCH}
Maintainer: Yggdrasill Maintainers <${HOMEPAGE}>
Section: editors
Priority: optional
Homepage: ${HOMEPAGE}
Installed-Size: ${INSTALLED_SIZE_KB}
Depends: libgtk-3-0t64 | libgtk-3-0, liblzma5
Recommends: zenity | kdialog, xdg-utils
Description: AI writing and roleplay workbench
 Yggdrasill is a desktop AI writing and roleplay workbench powered by
 a deterministic worldbook engine.
EOF
chmod 0644 "$DEB_STAGE/DEBIAN/control"

for script_name in postinst postrm; do
  cat > "$DEB_STAGE/DEBIAN/${script_name}" <<'EOF'
#!/bin/sh
set -eu
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi
exit 0
EOF
  chmod 0755 "$DEB_STAGE/DEBIAN/${script_name}"
done

# 3. Materialize RPM spec (disabling auto-req/prov and strip to protect Flutter AOT libapp.so)
SPEC_FILE="$RPM_TOPDIR/SPECS/yggdrasill.spec"
cat > "$SPEC_FILE" <<EOF
%global debug_package %{nil}
%global _build_id_links none
%define __strip /bin/true
%define __os_install_post %{nil}

Name:           yggdrasill
Version:        ${PKG_VERSION}
Release:        1
Summary:        AI writing and roleplay workbench
License:        AGPL-3.0-only
URL:            ${HOMEPAGE}
ExclusiveArch:  ${RPM_ARCH}
AutoReqProv:    no
Requires:       libgtk-3.so.0()(64bit)
Requires:       liblzma.so.5()(64bit)
Requires:       libstdc++.so.6()(64bit)
Requires:       libgcc_s.so.1()(64bit)
Requires:       libglib-2.0.so.0()(64bit)

%description
Yggdrasill is a desktop AI writing and roleplay workbench powered by
a deterministic worldbook engine.

%install
rm -rf "%{buildroot}"
mkdir -p "%{buildroot}"
cp -a "%{_stage_root}/." "%{buildroot}/"

%post
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi

%postun
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi

%files
%defattr(-,root,root,-)
/opt/yggdrasill
/usr/bin/yggdrasill
/usr/share/applications/${APP_ID}.desktop
/usr/share/icons/hicolor/128x128/apps/${APP_ID}.png
/usr/share/icons/hicolor/256x256/apps/${APP_ID}.png
/usr/share/icons/hicolor/512x512/apps/${APP_ID}.png
%dir /usr/share/doc/yggdrasill
%license /usr/share/doc/yggdrasill/LICENSE
%license /usr/share/doc/yggdrasill/NOTICE
EOF

# 4. Build requested formats
if [ "$WANT_TAR" -eq 1 ]; then
  mkdir -p "$TAR_STAGE/bundle"
  cp -a "$BUNDLE_DIR/." "$TAR_STAGE/bundle/"
  TAR_OUT="${OUT_DIR}/${NAME_PREFIX}.tar.gz"
  tar -czf "$TAR_OUT" -C "$TAR_STAGE" bundle
  test -s "$TAR_OUT"
  echo "[package-linux] built tarball: $TAR_OUT"
fi

if [ "$WANT_DEB" -eq 1 ]; then
  if ! command -v dpkg-deb >/dev/null 2>&1; then
    echo "ERROR: dpkg-deb is required to build .deb packages" >&2
    exit 1
  fi
  DEB_OUT="${OUT_DIR}/${NAME_PREFIX}.deb"
  dpkg-deb --root-owner-group --build "$DEB_STAGE" "$DEB_OUT"
  test -s "$DEB_OUT"

  DEB_INFO="$(dpkg-deb --info "$DEB_OUT")"
  DEB_CONTENTS="$(dpkg-deb --contents "$DEB_OUT")"
  printf '%s\n' "$DEB_INFO"
  printf '%s\n' "$DEB_INFO" | grep -Fq 'Package: yggdrasill'
  printf '%s\n' "$DEB_INFO" | grep -Fq "Architecture: ${DEB_ARCH}"
  printf '%s\n' "$DEB_INFO" | grep -Fq 'Depends: libgtk-3-0t64 | libgtk-3-0, liblzma5'
  for expected_path in \
    './opt/yggdrasill/yggdrasill_client' \
    './opt/yggdrasill/lib/libygg_rust_core.so' \
    './usr/bin/yggdrasill' \
    "./usr/share/applications/${APP_ID}.desktop" \
    "./usr/share/icons/hicolor/128x128/apps/${APP_ID}.png" \
    "./usr/share/icons/hicolor/256x256/apps/${APP_ID}.png" \
    "./usr/share/icons/hicolor/512x512/apps/${APP_ID}.png" \
    './usr/share/doc/yggdrasill/LICENSE' \
    './usr/share/doc/yggdrasill/NOTICE'; do
    if ! printf '%s\n' "$DEB_CONTENTS" | grep -Fq "$expected_path"; then
      echo "ERROR: .deb missing expected path: $expected_path" >&2
      exit 1
    fi
  done
  echo "[package-linux] verified deb: $DEB_OUT"
fi

if [ "$WANT_RPM" -eq 1 ]; then
  if ! command -v rpmbuild >/dev/null 2>&1 || ! command -v rpm >/dev/null 2>&1; then
    echo "ERROR: rpmbuild and rpm are required to build .rpm packages" >&2
    exit 1
  fi
  rpmbuild \
    --target "${RPM_ARCH}" \
    --define "_topdir $RPM_TOPDIR" \
    --define "_stage_root $COMMON_ROOT" \
    -bb "$SPEC_FILE"

  BUILT_RPM="$(find "$RPM_TOPDIR/RPMS" -type f -name '*.rpm' | head -n 1)"
  if [ -z "$BUILT_RPM" ] || [ ! -s "$BUILT_RPM" ]; then
    echo "ERROR: rpmbuild did not produce an .rpm package" >&2
    exit 1
  fi
  RPM_OUT="${OUT_DIR}/${NAME_PREFIX}.rpm"
  cp -f "$BUILT_RPM" "$RPM_OUT"
  test -s "$RPM_OUT"

  RPM_INFO="$(rpm -qp --info "$RPM_OUT")"
  RPM_REQS="$(rpm -qp --requires "$RPM_OUT")"
  RPM_FILES="$(rpm -qpl "$RPM_OUT")"
  printf '%s\n' "$RPM_INFO"
  for expected_req in \
    'libgtk-3.so.0()(64bit)' \
    'liblzma.so.5()(64bit)' \
    'libstdc++.so.6()(64bit)' \
    'libgcc_s.so.1()(64bit)' \
    'libglib-2.0.so.0()(64bit)'; do
    if ! printf '%s\n' "$RPM_REQS" | grep -Fxq "$expected_req"; then
      echo "ERROR: .rpm missing expected requirement: $expected_req" >&2
      printf '%s\n' "$RPM_REQS" >&2
      exit 1
    fi
  done
  for forbidden_req in 'libflutter_linux_gtk.so' 'libygg_rust_core.so'; do
    if printf '%s\n' "$RPM_REQS" | grep -Fq "$forbidden_req"; then
      echo "ERROR: .rpm leaked bundled library into Requires: $forbidden_req" >&2
      printf '%s\n' "$RPM_REQS" >&2
      exit 1
    fi
  done
  for expected_path in \
    '/opt/yggdrasill/yggdrasill_client' \
    '/opt/yggdrasill/lib/libygg_rust_core.so' \
    '/usr/bin/yggdrasill' \
    "/usr/share/applications/${APP_ID}.desktop" \
    "/usr/share/icons/hicolor/128x128/apps/${APP_ID}.png" \
    "/usr/share/icons/hicolor/256x256/apps/${APP_ID}.png" \
    "/usr/share/icons/hicolor/512x512/apps/${APP_ID}.png" \
    '/usr/share/doc/yggdrasill/LICENSE' \
    '/usr/share/doc/yggdrasill/NOTICE'; do
    if ! printf '%s\n' "$RPM_FILES" | grep -Fxq "$expected_path"; then
      echo "ERROR: .rpm missing expected path: $expected_path" >&2
      exit 1
    fi
  done
  echo "[package-linux] verified rpm: $RPM_OUT"
fi
