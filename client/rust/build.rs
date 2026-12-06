use std::path::Path;

fn main() {
    let assets = [
        "assets/ygg_pure.generated.js",
        "assets/ygg_defaults.generated.json",
    ];

    for rel in assets {
        println!("cargo:rerun-if-changed={rel}");
        if !Path::new(rel).exists() {
            panic!(
                "\n\n[ygg_rust_core] 缺少构建期纯 JS 引擎产物：{rel}\n\
                 请先在仓库根目录运行：\n\n  \
                 node client/scripts/prepare-engine.mjs\n\n\
                 （若尚未安装根仓构建依赖 esbuild，请先在仓库根目录执行 `npm ci`）\n"
            );
        }
    }
}
