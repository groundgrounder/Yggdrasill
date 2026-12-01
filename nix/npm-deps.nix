{ fetchNpmDeps, lib }:
let
  fromLock = name: lockFile: hash:
    fetchNpmDeps {
      inherit name hash;
      src = lib.fileset.toSource {
        root = dirOf lockFile;
        fileset = lockFile;
      };
    };
in
{
  root = fromLock "ygg-npm-deps" ../package-lock.json "sha256-PO2a9IYgTlCTl1lto5T62b+vTotbyvHe1PdbZE7GbKQ=";
  studioUi = fromLock "ygg-studio-ui-npm-deps" ../studio-ui/package-lock.json "sha256-6wXNbF48IX1K17feTiNUEUys/o+evWPd2d1g27a/PFk=";
  app = fromLock "ygg-studio-app-npm-deps" ../app/package-lock.json "sha256-yCh9PXicmeRKKqnyZk+q7wnbWSpi6shaOdAOk3Y/kvg=";
}
