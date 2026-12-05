{ pkgs, src, npmDeps }:
let
  inherit (pkgs) lib nodejs_22;
  inherit (lib.importJSON ../package.json) version;
in
pkgs.stdenvNoCC.mkDerivation {
  pname = "ygg";
  inherit version src;

  patches = [ ./ygg-pack-output.patch ];
  nativeBuildInputs = [ nodejs_22 pkgs.makeWrapper ];

  buildPhase = ''
    runHook preBuild
    export HOME="$TMPDIR"
    npm ci --offline --ignore-scripts --no-audit --cache "${npmDeps.root}"
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall

    appDir="$out/lib/yggdrasill"
    mkdir -p "$appDir" "$out/bin"
    cp -r cli core checker adapter view defaults templates skills node_modules package*.json "$appDir/"
    makeWrapper "${nodejs_22}/bin/node" "$out/bin/ygg" \
      --add-flags "$appDir/cli/ygg.mjs"

    runHook postInstall
  '';

  meta = {
    description = "Yggdrasill worldbook command-line tools";
    license = lib.licenses.agpl3Only;
    mainProgram = "ygg";
  };
}
