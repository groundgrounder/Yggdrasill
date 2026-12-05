{ fetchNpmDeps, writeTextDir }:
let
  # prefetch-npm-deps copies the input lockfile verbatim into $out, so the
  # fixed-output hash would otherwise change on every release version bump.
  # Normalize only the root version fields ("version" and packages."".version)
  # before hashing; the dependency tree and integrity fields stay untouched.
  normalizedVersion = "0.0.0";

  normalizeLock =
    lockFile:
    let
      lock = builtins.fromJSON (builtins.readFile lockFile);
      withVersion = lock // {
        version = normalizedVersion;
      };
      packages =
        if lock ? packages && lock.packages ? "" then
          lock.packages // {
            "" = lock.packages."" // {
              version = normalizedVersion;
            };
          }
        else
          null;
    in
    writeTextDir "package-lock.json" (
      builtins.toJSON (if packages == null then withVersion else withVersion // { inherit packages; })
    );

  fromLock = name: lockFile: hash:
    fetchNpmDeps {
      inherit name hash;
      src = normalizeLock lockFile;
    };
in
{
  root = fromLock "ygg-npm-deps" ../package-lock.json "sha256-K3Tq5AnW9jQvBX67npAXrnMfGGD5x+i48DQfEUgOpZs=";
  studioUi = fromLock "ygg-studio-ui-npm-deps" ../studio-ui/package-lock.json "sha256-SFW3TrhFYikjKDoTYP9xD9NqbLoV550EsghfdiKVoRw=";
  app = fromLock "ygg-studio-app-npm-deps" ../app/package-lock.json "sha256-1icALTw6gyTz01OCMlwX9tFLGbGjFSyiH2pO7PDaKys=";
}
