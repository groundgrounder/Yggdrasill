# Yggdrasill Studio 桌面端（Tauri 2 · Windows / macOS / Linux）

Yggdrasill 作者工坊独立桌面应用，采用 **Rust 原生安全 I/O + WebView 内嵌纯 JS 域引擎 + 离线 `esbuild-wasm`** 架构。

## 零 Node.js 运行说明

- 编译完成后的桌面安装包（Linux `.deb` / `.rpm` / `.AppImage`、macOS `.app` / `.dmg`、Windows `.exe` NSIS / `.msi`）**不依赖也不探测宿主机 Node.js**，终端用户未安装 Node.js 亦可离线使用全部新建项目（与 `ygg init` 100% 等价）、编辑、实时检查、世界主树/局部关系/如果/上下文预览、外观主题校验、全库快照回滚、一键角色卡打包（`esbuild-wasm`）与「打开成品卡」自动校验解包入库能力。
- Linux 端文件/目录选择对话框经 `xdg-desktop-portal`（纯 Rust `rfd/xdg-portal` D-Bus 门户）调用系统原生门户，不再调用 `gtk_file_chooser_native_new` 也不依赖 `gtk+3` FileChooser GSettings schema（`org.gtk.Settings.FileChooser`），可在 NixOS / Wayland / Niri / KDE / GNOME 下直接运行无崩溃；macOS 端继续使用原生 `NSOpenPanel` / `NSSavePanel`；Windows 端使用原生文件对话框（`IFileDialog`）与系统 ConPTY 内置终端（按序探测 `pwsh.exe` / `powershell.exe` / `%COMSPEC%` / `cmd.exe`）。
- 打包所需的 `esbuild.wasm` 与 64 份程序源文件在构建期通过 `npm run prepare:assets` 本地采集并嵌入应用资源，运行期前端 CSP 保持严格零外链。
- 顶栏「Skill 与指南」同步能力采用 **Rust 纯 `rustls`（零 OpenSSL / 零 `native-tls`）单次显式拉取 + 构建期内置离线快照兜底**：仅在用户显式点击同步时发起单次请求，零静默后台联网；写入 `.agents/skills/`（可选 `.claude/skills/`）时严格保护用户自定义 Skill，并将完整官方《作者指南》镜像至项目 `<项目根>/世界树文档/` 供左侧文件树只读查阅（绝不污染 `世界书/` 检查、哈希与打包产物）。
- 仅在开发或自行源码编译时需要 Node.js >= 20 与 Rust 工具链。

## 交互亮点

- **统一三区自由编排与多实例 PTY 终端**：左/右/底三区采用统一单层工具栏，语义/目录/搜索/诊断/改动 5 项静态工具与多实例 PTY 终端（支持自定义启动命令、参数与环境变量配置档）平级共处，支持 `+` 添加/移入、标签右键移区/重启/关闭、中键关闭、拖拽跨区与顶栏快捷投放，分隔条支持拖拽及键盘调宽并记住偏好（双击恢复默认）；顶层常驻终端池保证运行中终端跨区迁移或收起（`Ctrl/Cmd+J`）不断连、不丢输出，底栏承载「改动」时自动切换宽屏左右双列 Diff。
- **编辑器保活、智能导航与诊断联动**：中区标签栏支持同名父目录消歧、中键关闭、`Ctrl/Cmd+W` 与右键批量关闭（跳过脏文件）；YAML 编辑器按路径缓存编辑态与滚动位置，切签保留撤销历史，默认开启软换行并支持文件内诊断步进、`Ctrl/Cmd+点击` 引用跳转与上下文轻量补全；`Ctrl/Cmd+P` 支持空格多词分词与事件/角色组/事件串语义直达；诊断面板支持按文件/按规则分组、一键复制与安全单行发往活跃终端。
- **世界主树弹性序列分支时间轴与 6 套保活视图**：同一事件串的顺序事件同行排布、分支与互斥自动换行分层并绘制分叉/合流连线；支持初始自动全览全景微缩与无级对数缩放、`Ctrl/Cmd+滚轮` 或触控板捏合光标定点缩放及画布空白区拖拽平移；世界主树、局部关系、角色汇总、如果推演、上下文预览与外观预览 6 套视图切换标签时保持挂载并还原滚动位置，其中如果推演与上下文预览支持多世界线切换与大项目紧凑搜索选择器。
- **受管文件管理、规范模板与打包闭环**：左侧树支持安全新建、重命名、删除与 5 类规范实体模板新建（事件 / 两层角色组 / 条目 / 事件串 / 空白文件，创建即通过检查）；内置「世界书规范工具」弹窗，支持图形化预演并在自动拍快照后安全执行全库 `format` 与 `migrate`；打包弹窗支持从旧 `.json`/`.png` 成品卡一键导入兼容程序指纹，并支持附带封面导出 `.png` 或 `.json` 成品卡。

## 安装与运行

### Linux RPM

在 Fedora 等使用 DNF 的发行版上，下载 Linux 构建产物后，在 `.rpm` 所在目录运行 `sudo dnf install ./*.rpm`。桌面菜单和 `yggdrasill-studio` 命令均可启动作者工坊。

### NixOS 与 Nix

在 Linux x86_64 与 AArch64 上，Flake 默认安装或运行作者工坊。桌面包提供 `yggdrasill-studio` 命令、桌面菜单入口和图标。文件选择使用桌面会话的 XDG Desktop Portal，NixOS 上需配置与桌面环境匹配的 portal 后端。

```sh
nix profile add github:groundgrounder/Yggdrasill
nix run github:groundgrounder/Yggdrasill
```

四个平台都提供 `packages.<system>.ygg`。在 macOS 上，Flake 默认包和默认运行入口均为 `ygg`，桌面应用通过 `.dmg` 分发。

```sh
nix profile add github:groundgrounder/Yggdrasill#ygg
nix run github:groundgrounder/Yggdrasill#ygg -- --version
```

通过 Nix 安装的 `ygg pack` 将生成文件写入当前工作目录的 `adapter/`，成品卡位于 `adapter/dist/`。

使用 NixOS 配置管理软件包时，可将 `github:groundgrounder/Yggdrasill` 配为 Flake input `yggdrasill`，再把 `inputs.yggdrasill` 传入系统模块。以下示例安装两个软件包：

```nix
{ pkgs, yggdrasill, ... }:
{
  nixpkgs.overlays = [ yggdrasill.overlays.default ];
  environment.systemPackages = [ pkgs.yggdrasill-studio pkgs.ygg ];
}
```

## 依赖安装（源码开发 / 构建）

在仓库根目录依次安装根仓、`studio-ui` 与 `app` 依赖：

```sh
npm ci
npm --prefix studio-ui ci
npm --prefix app ci
```

### NixOS

仓库根目录提供统一 `flake.nix` 开发环境（含 `rustc`、`cargo`、`clippy`、`rustfmt`、`webkitgtk_4_1`、`gtk3`、`libsoup_3`、`nodejs_22`）：

```sh
nix develop path:.
```

### Ubuntu / Debian Linux

```sh
sudo apt-get update
sudo apt-get install -y \
  libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev \
  patchelf libssl-dev libgtk-3-dev libsoup-3.0-dev
```

### macOS

需安装 Xcode Command Line Tools 与 Rust 工具链（`rustup`）。

### Windows

需安装 Visual Studio C++ Build Tools（MSVC）、Microsoft Edge WebView2 Runtime（Windows 11 默认内置）与 Rust 工具链（`rustup`）。

## 本地开发与验证命令

```sh
# 1. 采集本地 esbuild.wasm 与 64 份程序源文件（predev / prebuild / pretest 自动触发）
npm --prefix app run prepare:assets

# 2. 启动 Tauri 2 桌面开发模式
npm --prefix app run tauri -- dev

# 3. 前端类型检查、零 Node 引擎与打包回归测试、生产构建
npm --prefix app run typecheck
npm --prefix app test
npm --prefix app run build

# 4. 纯静态网页体验版（GitHub Pages）开发预览与生产构建
npm --prefix app run dev:web
npm --prefix app run build:web

# 5. Rust 门禁（格式、零告警 clippy、单元测试）
cargo --manifest-path app/src-tauri/Cargo.toml fmt --check
cargo --manifest-path app/src-tauri/Cargo.toml clippy --all-targets -- -D warnings
cargo --manifest-path app/src-tauri/Cargo.toml test
```

## 纯静态网页体验版与桌面版能力对照

`app/vite.web.config.ts` 复用同一套 `studio-ui` 与 `app/src/engine` 纯浏览器域引擎，构建期剥离 Tauri 与 xterm 并生成纯静态产物 `app/dist-web/`（由 `.github/workflows/studio-pages.yml` 自动部署至 [GitHub Pages](https://groundgrounder.github.io/Yggdrasill/)）。`esbuild.wasm` 与程序清单仅在用户主动触发「打包角色卡」时按需懒加载。

| 能力 | 纯静态网页体验版（Web） | 独立桌面版（Tauri 2） |
|---|---|---|
| 开箱示例 | 内置《三国演义》可编辑内存沙盒（支持一键重置） | 打开或新建本地项目目录 |
| 6 套视图与实时诊断 | 全部支持（纯浏览器本地运算，零服务器上传） | 全部支持 |
| 编辑与会话快照回滚 | 支持（会话内纯内存快照、行级 Diff 与回滚） | 支持（外部目录全库快照与磁盘原子回滚） |
| 打开成品卡（`.json`/`.png`） | 浏览器纯内存解包进入可编辑工作区（打开 `.png` 自动继承原封面） | 静态校验并解包还原为本地项目目录 |
| 打包角色卡（`esbuild-wasm`） | 按需懒加载打包，支持导入旧卡兼容指纹并导出 `.json` 或带封面 `.png` 新卡 | 离线本地打包，支持导入旧卡兼容指纹并原子写入 `.json` 或带封面 `.png` 新卡 |
| 文件管理与规范实体模板 | 支持（新建、重命名、删除与 5 类规范实体模板新建） | 支持（安全路径守卫、新建/批量新建、重命名、删除与 5 类规范实体模板新建） |
| 世界书规范工具（`format` / `migrate`） | 支持（图形化预演并自动拍内存快照后安全执行全库排版与迁移） | 支持（图形化预演并自动拍磁盘快照后安全执行全库排版与迁移） |
| 本地目录直连与写回 | Chrome / Edge 经 File System Access API 支持 | 三端原生文件系统访问与后台文件监听 |
| 新建项目 / Skill 同步 / 内置 PTY 终端 | 不提供（顶栏提供桌面版下载入口） | 全部原生支持 |

## 发布构建命令

```sh
# 仅编译独立 Windows/macOS/Linux release 二进制（内嵌 app/dist/ 与 esbuild.wasm）
npm --prefix app run build
cargo --manifest-path app/src-tauri/Cargo.toml build --release --features tauri/custom-protocol

# 产出 Linux 安装包（.deb / .rpm / .AppImage）
npm --prefix app run tauri -- build --bundles deb,rpm,appimage

# 产出 macOS 安装包（.app / .dmg，无签名本地构建）
npm --prefix app run tauri -- build --bundles app,dmg

# 产出 Windows x64 安装包（NSIS .exe / WiX .msi）
npm --prefix app run tauri -- build --bundles nsis,msi
```

GitHub Actions 工作流 `.github/workflows/studio-app.yml` 在 `push` 到 `main`、PR 与手动 `workflow_dispatch` 时自动并行构建并归档三端产物：

- `yggdrasill-studio-linux`（`ubuntu-24.04`：`.deb` / `.rpm` / `.AppImage`）
- `yggdrasill-studio-macos`（`macos-latest`：`.app` / `.dmg`）
- `yggdrasill-studio-windows`（`windows-latest`：NSIS `.exe` / WiX `.msi`）

## 快捷键清单

| 快捷键（Windows / Linux / macOS） | 功能 |
|---|---|
| `Ctrl+S` / `Cmd+S` | 保存当前编辑器文件并实时触发世界书检查 |
| `Ctrl+W` / `Cmd+W` | 关闭当前编辑区标签（存在未保存修改时二次确认） |
| `Ctrl+P` / `Cmd+P` | 打开快速跳转面板（支持多词分词与事件/角色组/事件串语义直达） |
| `Ctrl+B` / `Cmd+B` | 切换左侧工具区显隐 |
| `Ctrl+I` / `Cmd+I` | 切换右侧工具区显隐 |
| `Ctrl+J` / `Cmd+J` | 切换底部工具区（含终端与移入底栏的工具）显隐 |
