{ pkgs, src, npmDeps }:
let
  inherit (pkgs) lib;
  appId = "dev.groundgrounder.yggdrasill_client";
  binaryName = "yggdrasill_client";
  iconSource = "linux/packaging/icons";
  iconData = lib.makeSearchPath "share" (with pkgs; [ adwaita-icon-theme hicolor-icon-theme ]);
  pubspec = builtins.readFile ../client/pubspec.yaml;
  version = lib.removePrefix "version: " (
    lib.findFirst (lib.hasPrefix "version: ") (throw "Missing client pubspec version") (
      lib.splitString "\n" pubspec
    )
  );

  assets = pkgs.runCommand "yggdrasill-client-assets" {
    nativeBuildInputs = [ pkgs.nodejs_22 ];
  } ''
    cp -r "${src}" source
    chmod -R u+w source
    cd source

    export HOME="$TMPDIR"
    npm ci --offline --ignore-scripts --no-audit --cache "${npmDeps.root}"
    node client/scripts/prepare-engine.mjs

    install -Dt "$out/rust" client/rust/assets/ygg_*.generated.*
    install -Dt "$out/flutter" client/assets/bundled/sanguo.generated.zip client/assets/bundled/camelot.generated.zip
  '';

  rustLib = pkgs.rustPlatform.buildRustPackage {
    pname = "ygg-rust-core";
    inherit version src;
    sourceRoot = "source/client/rust";
    cargoLock.lockFile = ../client/rust/Cargo.lock;
    cargoBuildFlags = [ "--lib" "--bin" "yggdrasill-mcp" ];
    # Integration tests run in the development shell and use local fixtures and network sockets.
    doCheck = false;

    preBuild = ''
      cp "${assets}"/rust/* assets/
    '';
  };
in
pkgs.flutter344.buildFlutterApplication {
  pname = "yggdrasill";
  inherit version src;
  sourceRoot = "source/client";
  # Nixpkgs takes a JSON lock at evaluation time. Verify it against the project lock in the sandbox.
  pubspecLock = lib.importJSON ./client-pubspec.lock.json;

  nativeBuildInputs = with pkgs; [ copyDesktopItems yq ];
  buildInputs = with pkgs; [
    gtk3
    xz
    gsettings-desktop-schemas
  ];

  prePatch = ''
    yq -S . pubspec.lock > "$TMPDIR/ygg-pubspec-lock.json"
    jq -S . "${./client-pubspec.lock.json}" | diff -u "$TMPDIR/ygg-pubspec-lock.json" -
  '';

  env.YGG_PREBUILT_RUST_LIB = "${rustLib}/lib/libygg_rust_core.so";
  flutterBuildFlags = [ "--no-pub" ];
  preBuild = ''
    install -Dm644 "${assets}/flutter/sanguo.generated.zip" assets/bundled/sanguo.generated.zip
    install -Dm644 "${assets}/flutter/camelot.generated.zip" assets/bundled/camelot.generated.zip

    # Flutter normally creates these links during pub get. Its package config
    # already points to locked dependencies populated by the Nix Dart hook.
    plugins=linux/flutter/ephemeral/.plugin_symlinks
    mkdir -p "$plugins"
    jq -r '.packages[] | select(.rootUri | startswith("file://"))
      | [.name, (.rootUri | ltrimstr("file://"))] | @tsv' \
      .dart_tool/package_config.json > "$TMPDIR/ygg-package-paths.tsv"
    while IFS=$'\t' read -r name packagePath; do
      if [ -f "$packagePath/linux/CMakeLists.txt" ]; then
        ln -s "$packagePath" "$plugins/$name"
      fi
    done < "$TMPDIR/ygg-package-paths.tsv"
  '';

  postInstall = ''
    mv "$out/bin/${binaryName}" "$out/bin/yggdrasill"
    install -Dm0755 "${rustLib}/bin/yggdrasill-mcp" "$out/app/yggdrasill/yggdrasill-mcp"
    install -Dm0755 "${rustLib}/bin/yggdrasill-mcp" "$out/bin/yggdrasill-mcp"
    for size in 128 256 512; do
      install -Dm644 "${iconSource}/app_icon_''${size}.png" \
        "$out/share/icons/hicolor/''${size}x''${size}/apps/${appId}.png"
    done
  '';

  # The Dart FFI loader also opens the bundled library by name at runtime.
  extraWrapProgramArgs = ''
    --prefix LD_LIBRARY_PATH : "$out/app/yggdrasill/lib" \
    --prefix XDG_DATA_DIRS : "${iconData}" \
    --suffix PATH : "${lib.makeBinPath (with pkgs; [ zenity xdg-utils ])}"
  '';

  desktopItems = [
    (pkgs.makeDesktopItem {
      name = appId;
      desktopName = "Yggdrasill";
      exec = "yggdrasill";
      icon = appId;
      startupWMClass = appId;
      categories = [ "Office" ];
    })
  ];

  meta = {
    description = "Yggdrasill Flutter and QuickJS desktop client";
    license = lib.licenses.agpl3Only;
    mainProgram = "yggdrasill";
    platforms = lib.platforms.linux;
  };
}
