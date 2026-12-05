{
  description = "Yggdrasill 作者工坊桌面端、ygg CLI 与开发环境";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";
  };

  outputs =
    { self, nixpkgs }:
    let
      inherit (nixpkgs) lib;
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
        "x86_64-darwin"
      ];
      forAllSystems = lib.genAttrs systems;
      forEachSystem = f: forAllSystems (system: f nixpkgs.legacyPackages.${system});

      src = lib.cleanSourceWith {
        src = ./.;
        filter = path: type:
          let
            relativePath = lib.removePrefix (toString ./. + "/") (toString path);
          in
          lib.cleanSourceFilter path type
          && !(lib.elem (baseNameOf path) [ ".git" "node_modules" "target" ])
          && !(lib.elem relativePath [
            "adapter/bundle.generated.json"
            "adapter/dist"
            "app/dist"
            "app/public/esbuild.wasm"
            "app/src/engine/program-assets.generated.json"
            "app/src-tauri/gen"
            "flake.lock"
            "flake.nix"
            "nix"
            "studio-ui/.vite"
            "studio-ui/dist"
          ]);
      };

      linuxBuildInputs = pkgs: with pkgs; [
        webkitgtk_4_1
        gtk3
        libsoup_3
        glib
        glib-networking
        cairo
        pango
        gdk-pixbuf
        atk
        librsvg
        openssl
        gsettings-desktop-schemas
        adwaita-icon-theme
        hicolor-icon-theme
      ];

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
        // lib.optionalAttrs prev.stdenv.hostPlatform.isLinux {
          yggdrasill-studio = import ./nix/studio.nix {
            pkgs = final;
            inherit src npmDeps;
            linuxBuildInputs = linuxBuildInputs final;
          };
        };

      packages = forEachSystem (pkgs:
        let
          local = self.overlays.default pkgs pkgs;
        in
        local // { default = local.yggdrasill-studio or local.ygg; }
      );

      apps = forAllSystems (system: {
        default = asApp self.packages.${system}.default;
        ygg = asApp self.packages.${system}.ygg;
      });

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
            test -s ${packages.ygg}/lib/yggdrasill/skills/ygg-migrate/scripts/unpack-card.mjs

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
        // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          yggdrasill-studio = packages.yggdrasill-studio;
        }
      );

      devShells = forEachSystem (pkgs:
        let
          isLinux = pkgs.stdenv.isLinux;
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
            ];

            buildInputs = pkgs.lib.optionals isLinux (linuxBuildInputs pkgs);

            shellHook = pkgs.lib.optionalString isLinux ''
              export XDG_DATA_DIRS="${pkgs.gsettings-desktop-schemas}/share/gsettings-schemas/${pkgs.gsettings-desktop-schemas.name}:${pkgs.gtk3}/share/gsettings-schemas/${pkgs.gtk3.name}:${pkgs.adwaita-icon-theme}/share:${pkgs.hicolor-icon-theme}/share:''${XDG_DATA_DIRS:-/usr/share}"
              export GIO_MODULE_DIR="${pkgs.glib-networking}/lib/gio/modules"
            '';
          };
        }
      );
    };
}
