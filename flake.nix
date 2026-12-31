{
  description = "Yggdrasill AI writing and roleplay workbench, ygg CLI, and development environment";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
    # Nixpkgs 26.11 removed Intel macOS support.
    nixpkgs-intel-darwin.url = "github:NixOS/nixpkgs/nixpkgs-26.05-darwin";
  };

  outputs =
    { self, nixpkgs, nixpkgs-intel-darwin }:
    let
      inherit (nixpkgs) lib;
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
        "x86_64-darwin"
      ];
      forAllSystems = lib.genAttrs systems;
      forEachSystem = f: forAllSystems (system:
        let
          input = if system == "x86_64-darwin" then nixpkgs-intel-darwin else nixpkgs;
        in
        f input.legacyPackages.${system}
      );

      src = lib.cleanSourceWith {
        src = ./.;
        filter = path: type:
          let
            relativePath = lib.removePrefix (toString ./. + "/") (toString path);
          in
          lib.cleanSourceFilter path type
          && !(lib.elem (baseNameOf path) [ ".git" ".dart_tool" "node_modules" "target" ])
          && !(lib.elem relativePath [
            "adapter/bundle.generated.json"
            "adapter/dist"
            "client/.flutter-plugins"
            "client/.flutter-plugins-dependencies"
            "client/.tmp-card-shell"
            "client/android/.gradle"
            "client/android/local.properties"
            "client/assets/bundled/sanguo.generated.zip"
            "client/build"
            "client/ios/Flutter/ephemeral"
            "client/ios/Pods"
            "client/linux/flutter/ephemeral"
            "client/macos/Flutter/ephemeral"
            "client/macos/Pods"
            "client/rust/assets/ygg_card_shell.generated.json.gz"
            "client/rust/assets/ygg_defaults.generated.json"
            "client/rust/assets/ygg_pure.generated.js"
            "client/windows/flutter/ephemeral"
            "flake.lock"
            "flake.nix"
            "nix"
            "result"
          ]);
      };

      asApp = package: {
        type = "app";
        program = lib.getExe package;
        meta.description = package.meta.description;
      };
    in
    {
      overlays.default = final: prev:
        let
          npmDeps = final.callPackage ./nix/npm-deps.nix { };
        in
        {
          ygg = import ./nix/ygg.nix { pkgs = final; inherit src npmDeps; };
        }
        // lib.optionalAttrs final.stdenv.hostPlatform.isLinux {
          yggdrasill = import ./nix/client.nix { pkgs = final; inherit src npmDeps; };
        };

      packages = forEachSystem (pkgs:
        let
          local = self.overlays.default pkgs pkgs;
        in
        local // { default = local.yggdrasill or local.ygg; }
      );

      apps = forAllSystems (system:
        let
          packages = self.packages.${system};
        in
        {
          default = asApp packages.default;
          ygg = asApp packages.ygg;
        }
        // lib.optionalAttrs (packages ? yggdrasill) {
          yggdrasill = asApp packages.yggdrasill;
        }
      );

      checks = forEachSystem (pkgs:
        let
          packages = self.packages.${pkgs.stdenv.hostPlatform.system};
        in
        {
          ygg = pkgs.runCommand "ygg-cli-check" { } ''
            ygg="${lib.getExe packages.ygg}"
            test "$("$ygg" --version)" = "yggdrasill ${packages.ygg.version}"
            "$ygg" check "${src}/test/fixtures/雾港/世界书"
            "$ygg" pack "${src}/test/fixtures/雾港"
            test -s adapter/bundle.generated.json
            test -s adapter/dist/雾港.json

            export HOME="$TMPDIR"
            project="$("$ygg" play inspect "${src}/test/fixtures/雾港")"
            grep -q '"kind": "yggdrasill-project"' <<<"$project"

            cat > "$TMPDIR/st-card.json" <<'EOF'
            {"spec":"chara_card_v2","spec_version":"2.0","data":{"name":"Smoke","description":"desc","first_mes":"hi"}}
            EOF
            card="$("$ygg" play inspect "$TMPDIR/st-card.json")"
            grep -q '"kind": "sillytavern"' <<<"$card"

            touch "$out"
          '';
        }
        // lib.optionalAttrs (packages ? yggdrasill) {
          yggdrasill = import ./nix/client-check.nix { inherit pkgs; client = packages.yggdrasill; };
        }
      );

      devShells = forEachSystem (pkgs:
        let
          inherit (pkgs.stdenv.hostPlatform) isLinux;
          iconData = lib.makeSearchPath "share" (with pkgs; [ adwaita-icon-theme hicolor-icon-theme ]);
          schemaData = lib.concatMapStringsSep ":" (
            pkg: "${lib.getLib pkg}/share/gsettings-schemas/${pkg.name}"
          ) (with pkgs; [ gsettings-desktop-schemas gtk3 ]);
          pkgConfig = lib.makeSearchPathOutput "dev" "lib/pkgconfig" (with pkgs; [ gtk3 xz ]);
        in
        {
          default = pkgs.mkShell {
            nativeBuildInputs = with pkgs; [
              rustc
              cargo
              clippy
              rustfmt
              pkg-config
              nodejs_22
            ] ++ lib.optionals isLinux [
              (flutter344.override {
                supportedTargetFlutterPlatforms = [ "universal" "linux" ];
              })
              clang
              cmake
              ninja
              # Cargokit resolves the host target through rustup for flutter run.
              rustup
              zenity
              xdg-utils
            ];
            buildInputs = with pkgs; lib.optionals isLinux [
              gtk3
              xz
              gsettings-desktop-schemas
              adwaita-icon-theme
              hicolor-icon-theme
            ];
            shellHook = lib.optionalString isLinux ''
              export XDG_DATA_DIRS="${iconData}:${schemaData}:''${XDG_DATA_DIRS:-/usr/local/share:/usr/share}"
              export PKG_CONFIG_PATH="${pkgConfig}''${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"
            '';
          };
        }
      );
    };
}
