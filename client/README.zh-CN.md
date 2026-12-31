<p align="right"><sub><a href="README.md">English</a> · <b>简体中文</b></sub></p>

# Yggdrasill Client (`client/`)

Yggdrasill 全平台客户端工程，采用 Flutter 与 Rust（`flutter_rust_bridge`, `rquickjs`, `rustls`）构建，面向 macOS, Linux, Windows 桌面端与 Android, iOS 移动端提供统一的写作与扮演工作台。日常创作操作见[创作指南](../docs/创作指南.md)，界面与交互细则见 [`DESIGN.md`](DESIGN.md)。

## 核心架构

- **内嵌纯 JS 内核**：构建期由 `node client/scripts/prepare-engine.mjs` 复用根仓锁定的 `esbuild@0.28.2` 打包 `core/pure.mjs`，产出 `client/rust/assets/ygg_pure.generated.js`, `ygg_defaults.generated.json`, `ygg_card_shell.generated.json.gz` 与示例包 `sanguo.generated.zip`，打包过程不改写纯 JS 内核源码。
- **内置官方技能包**：构建期由 `node client/scripts/prepare-skills.mjs` 按 `client/skills-lock.json` 锁定 [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills)（`v0.4.1`，含可选空间地图技能 `ygg-map`），确定性打包至 `client/rust/assets/ygg_skills.generated.json.gz`，支持完全离线校验并供内置 Agent 按需加载。
- **Rust 原生运行时（`client/rust/`）**：
  - `src/engine/`：在专用 QuickJS 工作线程中加载并执行纯 JS 内核，提供世界书校验、路由、扮演与写作引擎能力。
  - `src/llm/`：无 OpenSSL 依赖的纯 `rustls` OpenAI-compatible SSE 客户端，支持请求取消、`/models` 模型列表拉取、思考档位（`reasoning_effort`）及 `text`, `json_schema`, `prompt_json` 应答格式切换。
  - `src/agent/`：内置双轨 Tool-Calling AI 助手（原生 Function Calling 与文本结构化调用自动回退），支持渐进加载内置技能、轻量后台模型子调用、项目文件读写、只读读取 `reference/`（兼容旧 `来源资料/`；禁止改写或删除）、轮次改动统计与撤销。客户端 AI 助手屏蔽与工作台「扮演」模块重叠的 `ygg-play` 技能和扮演回合工具，并在系统提示词及本机 CLI 新建会话中注入宿主职责边界说明。
  - `src/cli_agent/`：桌面端本机 CLI Agent 双协议运行时（支持标准 ACP 协议和 Codex `app-server` 协议），支持常见 CLI 工具自动检测与自定义命令配置、连接测试、模型列表和思考档位缓存、独立的用户提问通道（与工具执行审批分离，在「自动允许」和「只读」权限档位下均暂停等待用户作答，密码字段回答不写入会话记录）、三态代理设置和本机独立配置文件（`cli_agents.json`，不参与 WebDAV 跨端覆盖）。
  - `src/mcp/`（及 `src/bin/yggdrasill_mcp.rs`）：随包 `yggdrasill-mcp` 辅助程序，经 stdio 暴露世界书、扮演、写作、创作规范与空间地图读写工具，`list_files`, `search_files`, `read_file` 只读文件检索工具（支持按行分页读取 `reference/` / 旧 `来源资料/`，不暴露通用文件写入工具），以及创作指南、作品指令和技能目录只读资源，支持 `--read-only` 只读模式、`--client-assistant` 客户端助手模式（屏蔽 `ygg-play` 技能与扮演回合工具，并在 `yggdrasill://guide` 返回宿主职责边界说明）和延迟目录绑定。桌面端 CLI Agent 自动挂载 `--client-assistant`，外部独立接入 `yggdrasill-mcp` 保持完整工具和技能集不变。
  - `src/api/`：`flutter_rust_bridge` v2 桥接层。
- **Flutter 工作台界面（`client/lib/`）**：
  - **桌面多窗格工作台**：macOS 一体透明顶栏与居中红绿灯、自由递归多窗格标签组、左侧常驻面板（`写作`、`扮演`、`世界`、`文件`、`工具`）、可视化视图（`事件树`、`关系图`、`角色档案`、`分支推演`、`上下文预览`、`地图`）与右侧内置 AI 助手栏。左侧「文件」面板支持浏览 `author/` 和只读 `reference/`（兼容旧 `作者资料/` 和 `来源资料/`；大于 512 KB 的来源文件仅预览前 256 KB），并提供「导入来源资料」和桌面端「打开所在文件夹」入口。
  - **移动端双态界面**：按操作系统分流进入「我的作品」书架、写作与扮演双态工作区以及全屏 AI 助手。
  - **主题视觉**：素白（默认，单平面细线网格与像素粒子世界树欢迎页）和暖纸（书卷平面）两套明暗预设主题，可在设置页正交切换。
  - **模型设置**：常用服务商可从下拉列表选择。桌面端主力模型和独立后台模型均可在 OpenAI 兼容 API 接口与本机 CLI Agent 之间切换。设置页边改边保存，并支持刷新模型列表和切换思考档位。
  - **扮演开局**：选择开局方案后可选择世界书中的角色，或填写新角色身份。确认后应用创建存档并打开扮演界面。
  - **首次引导**：首次打开客户端时，引导依次介绍工作台、配置模型和开始创作，最后可打开示例作品或进入工作台。
  - **多会话历史**：AI 助手在应用数据目录按作品保存多条历史会话（不写入作品文件夹），支持标题和正文搜索、按后端筛选、行内重命名、运行中禁删保护、内联权限确认、内联交互提问卡片（支持单选、「其他」自定义输入、多选、是与否切换、数值和密码遮罩输入）和双后端续聊。
  - **Markdown 渲染**：共享组件 `YggMarkdownView`（`lib/widgets/ygg_markdown_view.dart`）提供 `agent`（AI 助手和可折叠思考块，含代码块复制按钮、表格和作品内相对文件路径跳转）和 `prose`（扮演正文粗斜体、引用和场景分隔线）双模式原生轻量渲染。
  - **文案治理门禁**：`lib/l10n/copy-glossary.json` 与 `test/copy_governance_test.dart` 守卫术语、标点、单点标题与 `YggIcons` 线性图标覆盖。
- **四端应用图标**：`node client/scripts/generate-app-icons.mjs`（支持 `--check` 校验）以确定性算法生成像素矩阵世界树系统启动图标，涵盖 macOS 27 `AppIcon.icon` 分层包与回退 PNG，Linux 独立满幅 `hicolor` PNG，Windows 多分辨率 `.ico`，以及 Android 传统 `mipmap`、自适应和单色图标 XML。

## 云端同步

在设置的「云端同步」中填写 WebDAV 地址、凭据与同步口令，再测试连接。设置和 API Key 始终以 PBKDF2 派生密钥和 AES-256-GCM 加密。开启「加密作品内容」后，应用内作品文件也会加密。各设备使用同一个同步口令。

应用内作品按文件改动双向同步，遇到冲突时会保留副本。桌面本地目录可通过「备份到云端」上传可直接打开的 ZIP 快照，也可通过「转为同步作品」复制成独立的应用内作品。云端备份可从「云端备份」列表恢复为新作品。

## Linux 客户端

开启 Nix Flake 支持后，Linux 用户可直接运行或安装桌面客户端。

```sh
nix run github:groundgrounder/Yggdrasill
nix profile add github:groundgrounder/Yggdrasill
```

## 打包分发

- **Linux 安装包**
  发布工作流分别在 `ubuntu-22.04`（`x64`）和 `ubuntu-22.04-arm`（`arm64`）上运行 `client/linux/packaging/package-linux.sh --arch <x64|arm64>`，生成 `*-linux-x64.{deb,rpm,tar.gz}` 和 `*-linux-arm64.{deb,rpm,tar.gz}`。前两种安装包将客户端和随包 `yggdrasill-mcp` 辅助程序装入 `/opt/yggdrasill/`，并提供 `/usr/bin/yggdrasill` 启动脚本、桌面入口和多尺寸图标。
- **Windows 安装程序**：Inno Setup 6 脚本位于 `client/windows/installer/yggdrasill.iss`，支持通过 `/DArchAllowed=` 切换目标架构（默认 `x64compatible`，`arm64` 构建传入 `arm64`）。发版工作流分别在 `windows-2025`（`x64`）和 `windows-11-arm`（`arm64`）上产出标准安装程序（`*-windows-x64-setup.exe`, `*-windows-arm64-setup.exe`）和便携压缩包（`*-windows-x64.zip`, `*-windows-arm64.zip`），均内置对应架构的 MSVC CRT 运行库（`x64` 含 `vcruntime140.dll`, `vcruntime140_1.dll`, `msvcp140.dll`；`arm64` 含 `vcruntime140.dll`, `msvcp140.dll`，若运行库目录包含 `vcruntime140_1.dll` 则一并打包）和随包 `yggdrasill-mcp.exe`。
- **Android 正式签名**：通过 `--split-per-abi` 分别产出 `*-android-arm64.apk`（`arm64-v8a`）和 `*-android-x64.apk`（`x86_64`）两份独立 64 位安装包。`client/android/app/build.gradle.kts` 读取 `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` 环境变量执行 Release 签名，并支持 `ANDROID_REQUIRE_RELEASE_SIGNING=true` 强制缺参报错；`AndroidManifest.xml` 已设 `android:allowBackup="false"`。
- **macOS 桌面包**：`client/macos/Flutter/Flutter-Release.xcconfig` 与 `client/macos/Podfile` 通过 Xcode 条件变量 `YGG_HOST_ARCH_$(NATIVE_ARCH_ACTUAL)` 将构建机主机架构（含 `arm64e` 虚拟化环境）映射为 `arm64` 或 `x86_64` 单一架构编译，发版工作流分别在 `macos-latest`（`arm64`）和 `macos-15-intel`（`x64`）上产出 `*-macos-arm64.dmg` 和 `*-macos-x64.dmg`。`client/lib/main.dart` 在桌面端启用 `FilePicker.skipEntitlementsChecks()` 以适配无沙箱分发；发版工作流在 `Contents/Helpers/yggdrasill-mcp` 置入随包辅助程序，无 Developer ID 凭据时采用包级 ad-hoc 签名并校验 `Release.entitlements`。

## 构建资产准备

在仓库根目录执行：

```sh
npm ci
node client/scripts/prepare-engine.mjs
node client/scripts/prepare-skills.mjs
```

如需在更新锁定提交后重新生成内置技能锁文件与离线包，或重新生成四端应用图标：

```sh
node client/scripts/prepare-skills.mjs --refresh
node client/scripts/generate-app-icons.mjs
```

## Rust 本地检查

在 `client/rust/` 目录执行：

```sh
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo tree -i openssl-sys
cargo test
```

其中 `cargo tree -i openssl-sys` 须返回空匹配，确保保持纯 `rustls` 依赖。如需运行 Release 模式的 Dart FFI 冒烟测试，先在 `client/rust/` 执行 `cargo build --release`。

## Flutter 本地检查

在 `client/` 目录执行：

```sh
flutter pub get
flutter gen-l10n
flutter analyze
flutter test -r expanded
YGG_FFI_RELEASE=1 flutter test test/ffi_smoke_test.dart -r expanded
```

其中 `flutter test` 包含 `copy_governance_test.dart` 文案治理门禁；`YGG_FFI_RELEASE=1 flutter test test/ffi_smoke_test.dart` 针对 Release 动态库实测 Dart 到 Rust 的 FFI 调用与内置 `yggdrasill-skills`（`v0.4.1`）目录读取。
