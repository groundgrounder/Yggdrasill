{ pkgs, client }:
let
  appId = "dev.groundgrounder.yggdrasill_client";
  iconSource = ../client/linux/packaging/icons;
  bundle = "${client}/app/yggdrasill";
in
pkgs.runCommand "yggdrasill-client-check" { nativeBuildInputs = [ pkgs.glibc.bin pkgs.python3 ]; } ''
  test -x "${pkgs.lib.getExe client}"
  test -x "${bundle}/yggdrasill_client"
  test -s "${bundle}/lib/libygg_rust_core.so"
  for archive in sanguo.generated.zip camelot.generated.zip; do
    python3 - "${bundle}/data/flutter_assets/assets/bundled/$archive" <<'PY'
  import sys
  from zipfile import ZipFile

  with ZipFile(sys.argv[1]) as archive:
      bad_member = archive.testzip()
  if bad_member is not None:
      raise SystemExit(f"Invalid bundled ZIP member: {bad_member}")
  PY
  done

  desktop="${client}/share/applications/${appId}.desktop"
  grep -Fx 'Name=Yggdrasill' "$desktop"
  grep -Fx 'Exec=yggdrasill' "$desktop"
  grep -Fx 'Icon=${appId}' "$desktop"
  grep -Fx 'StartupWMClass=${appId}' "$desktop"
  for size in 128 256 512; do
    cmp "${iconSource}/app_icon_''${size}.png" \
      "${client}/share/icons/hicolor/''${size}x''${size}/apps/${appId}.png"
  done

  ldd "${bundle}/yggdrasill_client" > "$TMPDIR/ldd.txt"
  ldd "${bundle}/lib/libygg_rust_core.so" >> "$TMPDIR/ldd.txt"
  cat "$TMPDIR/ldd.txt"
  if grep -E 'not found|lib(ssl|crypto)\.so' "$TMPDIR/ldd.txt"; then
    exit 1
  fi

  touch "$out"
''
