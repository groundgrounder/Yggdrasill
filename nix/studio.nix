{ pkgs, src, npmDeps, linuxBuildInputs }:
let
  inherit (pkgs) lib;
  pname = "yggdrasill-studio";
  version = (lib.importJSON ../app/src-tauri/tauri.conf.json).version;

  frontend = pkgs.stdenvNoCC.mkDerivation {
    pname = "${pname}-frontend";
    inherit version src;

    nativeBuildInputs = [ pkgs.nodejs_22 ];

    buildPhase = ''
      runHook preBuild

      # The lockfiles include esbuild's version-matched native optional packages.
      # npm installs them from the cache even with lifecycle scripts disabled.
      export HOME="$TMPDIR"
      npm ci --offline --ignore-scripts --no-audit --cache "${npmDeps.root}"
      npm --prefix studio-ui ci --offline --ignore-scripts --no-audit --cache "${npmDeps.studioUi}"
      npm --prefix app ci --offline --ignore-scripts --no-audit --cache "${npmDeps.app}"
      patchShebangs --build app/node_modules
      npm --prefix app run build

      runHook postBuild
    '';

    installPhase = ''
      runHook preInstall
      test -s app/dist/index.html
      cmp app/public/esbuild.wasm app/dist/esbuild.wasm
      cp -r app/dist "$out"
      runHook postInstall
    '';
  };

  desktopItem = pkgs.makeDesktopItem {
    name = pname;
    desktopName = "Yggdrasill Studio";
    exec = pname;
    icon = pname;
    extraConfig.Categories = "Development;Utility;";
  };
in
pkgs.rustPlatform.buildRustPackage {
  inherit pname version src;

  cargoLock.lockFile = ../app/src-tauri/Cargo.lock;
  cargoRoot = "app/src-tauri";
  buildAndTestSubdir = "app/src-tauri";
  buildFeatures = [ "tauri/custom-protocol" ];

  nativeBuildInputs = [ pkgs.pkg-config pkgs.wrapGAppsHook3 ];
  buildInputs = linuxBuildInputs;

  preBuild = ''
    cp -r "${frontend}" app/dist
  '';

  installPhase = ''
    runHook preInstall

    install -Dm755 "target/${pkgs.stdenv.targetPlatform.rust.rustcTarget}/release/${pname}" "$out/bin/${pname}"
    install -Dm644 "${desktopItem}/share/applications/${pname}.desktop" \
      "$out/share/applications/${pname}.desktop"
    icons=app/src-tauri/icons
    iconDir="$out/share/icons/hicolor"
    install -Dm644 "$icons/32x32.png" "$iconDir/32x32/apps/${pname}.png"
    install -Dm644 "$icons/128x128.png" "$iconDir/128x128/apps/${pname}.png"
    install -Dm644 "$icons/128x128@2x.png" "$iconDir/256x256/apps/${pname}.png"

    runHook postInstall
  '';

  preFixup = ''
    gappsWrapperArgs+=(--set GIO_MODULE_DIR "${pkgs.glib-networking}/lib/gio/modules")
  '';

  meta = {
    description = "Yggdrasill Studio desktop app";
    license = lib.licenses.agpl3Only;
    mainProgram = pname;
    platforms = lib.platforms.linux;
  };
}
