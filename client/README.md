# Yggdrasill v1.0.0 Client (`client/`)

Yggdrasill 全平台 Flutter + Rust（`flutter_rust_bridge` + `rquickjs` + `rustls`）客户端底座工程。

- **单源纯 JS 内核**：构建期由 `node client/scripts/prepare-engine.mjs` 复用根仓锁定的 `esbuild@0.28.2` 打包 `core/pure.mjs`，产出 `client/rust/assets/ygg_pure.generated.js` 与 `client/rust/assets/ygg_defaults.generated.json`（不改写既有纯 JS 内核，不破坏 64 文件酒馆程序指纹）。
- **Rust 原生底座（`client/rust/`）**：
  - `src/engine/`：专用 QuickJS 工作线程加载并执行纯 JS 内核；
  - `src/llm/`：零 OpenSSL 的纯 `rustls` OpenAI-compatible SSE 流式客户端（支持取消与 `text` / `json_schema` / `prompt_json` 应答格式切换）；
  - `src/api/`：`flutter_rust_bridge` v2 对外桥接层。
- **Flutter UI 骨架（`client/lib/`）**：
  - `lib/theme/`：「温润编辑部 / 现代书卷风」暖纸亮色（Paper Light）与深炭暗色（Charcoal Dark）双主题 Design System；
  - `lib/l10n/`：`flutter_localizations` + `app_zh.arb` 中文骨架；
  - `lib/bridge/`：FRB 桥接网关与底座自检流程；
  - `lib/features/bootstrap/`：底座自检壳页面。

## 常用本地命令

在仓库根目录：

```sh
npm ci
node client/scripts/prepare-engine.mjs
```

Rust 检查与测试（`client/rust/`）：

```sh
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

Flutter 检查与测试（`client/`）：

```sh
flutter pub get
flutter gen-l10n
flutter analyze
flutter test
```
