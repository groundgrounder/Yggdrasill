# Yggdrasill 世界树

面向长篇 AI 角色扮演与交互叙事的**活世界系统**——以结构化「世界书」承载时间、空间、人物分期与因果分支，将叙事与状态解耦，让世界既能长篇连贯运转、又能边玩边生长，并沉淀为可游玩、可创作、可延续的世界资产。

- **活的世界**：人物分期、地点层级、事件因果与平行世界线构成「世界树」；既可进入既有宏大世界（如内置《三国演义》示例），也可零预设开玩、边玩边自然长出新的人物、地点与事件。
- **长篇连贯运转**：时间、物品、关系、伏笔与经历由状态协议持续追踪；按当前视角与预算动态路由上下文，不提前剧透未发生内容，支持任意楼层无损回滚与跨会话续玩。
- **可沉淀的世界资产**：世界书为开放的纯文本 YAML/TXT 文件，游玩经历可一键固化为新世界与续章；支持 AI Agent 直接游玩、命令行与作者工具创作校验，以及导出至 SillyTavern，并正推进 `v1.0.0` 全平台原生客户端，统一「游玩 / 创作 / 写作」。

内置公版示例《三国演义·第一至三回》（[`examples/三国演义/`](examples/三国演义/)，744 个世界书文件、总计约 **15.7 万字符**，含 37 个角色组、45 份分期档案、80 个公共条目、150 个事件），开局一轮 `ygg context`（方案 `榜前长叹`，地点 `涿县`，在场 `刘备`、`张飞`）仅抽取约 **9,344 字符**进入上下文（约占全库 6%；44 条已发生经历筛选 6 条，候选 1 条）。

## 快速上手

### 开始游玩

在任意支持 Agent Skills 的 AI Agent（如 Antigravity、Codex、Claude Code 等）中即可直接开玩（需 Node.js >= 20）：

```bash
npm install -g github:groundgrounder/Yggdrasill
npx skills add groundgrounder/Yggdrasill --skill ygg-play
```

建议在专属游玩目录（如 `roleplay/`）执行第二行并选择安装到当前项目，所有游玩操作由 `ygg play` 驱动：支持零预设热生长开局（`sandbox-init`）、挂载既有世界树目录或 `.png`/`.json` 成品卡（`card-init`，加 `--living` 允许本局继续生长）以及快转普通 SillyTavern 角色卡（`inspect`）；游玩中可用 `ygg play config` 调整文风、旁白角色与行动选项，用 `ygg play cast` 查看零剧透角色面板，用 `ygg play undo` 无损撤销，并随时通过 `ygg play export` 固化为标准世界书与续章。详见[官方 Skill 安装说明](skills/README.md#安装与加载)与 [`ygg play` 命令参考](docs/参考/命令.md#play)。

### 创作世界

- **命令行工具**（需 Node.js >= 20）：`ygg` 提供 14 个全英文参数子命令，配合 13 个分层作者 Skill（`npx skills add groundgrounder/Yggdrasill`）与本地离线作者视图 `ygg view`（支持本地目录编辑及成品卡纯内存只读浏览）完成建卡、查错与审阅。从源码体验《三国演义》示例：

  ```bash
  git clone https://github.com/groundgrounder/Yggdrasill.git && cd Yggdrasill && npm ci
  node cli/ygg.mjs check examples/三国演义/世界书          # 离线静态与抽样检查
  node cli/ygg.mjs view examples/三国演义/世界书 --port 0  # 启动本地作者视图
  node cli/ygg.mjs pack examples/三国演义                  # 打包兼容示例卡
  ```

- **Yggdrasill Studio（0.x）**：现行 Tauri 2 作者工坊归属 **0.x（`v0.8.x`）** 阶段，提供纯浏览器网页版与三端桌面安装包，无需安装 Node.js 即可离线编辑、审树与打包。可零安装访问 [**在线体验 Yggdrasill Studio（内置《三国演义》，零安装）**](https://groundgrounder.github.io/Yggdrasill/)（纯浏览器本地运算），或从 [GitHub Releases](https://github.com/groundgrounder/Yggdrasill/releases) 下载桌面版（NixOS / Nix 用户亦可运行 `nix profile add github:groundgrounder/Yggdrasill`）；完整功能说明见 [`app/README.md`](app/README.md)。

### 导出至 SillyTavern

`ygg pack` 可将世界树项目打包为离线可玩的增强角色卡（不含酒馆原生世界书，不污染全局列表，支持零外链声明式外观主题与卡内进度合流导出）。也可在 [GitHub Releases](https://github.com/groundgrounder/Yggdrasill/releases) 直接下载《三国演义》预构建示例卡 `sanguo-yanyi-ch01-03.json` 与配套**可选开箱预设** `yggdrasill.json`（[`presets/yggdrasill.json`](presets/yggdrasill.json)）；若沿用自有预设，需关闭要求模型输出变量或状态块的规则，避免与独立记账冲突。详细步骤见[第六章“酒馆适配”](docs/06-酒馆适配.md)与[预设说明](presets/README.md)。

## 核心机制

- **事件树**：事件按时间窗口、前提与排斥构成因果网络，主线、`if` 线与平行世界线共用同一结构，改写节点后冲突下游自动截断。
- **分期档案**：角色档案随关键事件与世界线推进自动切换，人物设定不锁死在开局快照。
- **动态上下文路由**：每轮仅按当前时间、地点链、在场者与最近提及抽取内容；在场者载入当前分期完整档案，未到场者只保留基本称呼，世界规模与单轮上下文长度解耦。
- **叙事与状态解耦**：叙事侧不夹带状态更新规则、专注正文；后台独立记账不带聊天历史（可指定轻量模型），提炼变更并经协议逐条校验落盘；状态按楼层命令确定性重放，支持无损回滚与世界书更新后的分级兼容升级。
- **热生长**：支持零预设开局，在游玩过程中增量沉淀新角色、地点、势力与事件。
- **续章固化**：任意一局的经历与新增设定可一键导出为标准纯文本世界书，直接作为新世界或续章的起点。

## 路线图

> 以下为**规划中**里程碑，不代表当前已发布功能。

- **v1.0.0 全平台原生客户端**：基于 **Flutter + Rust / QuickJS**，复用同一套世界树纯 JS 内核 [`core/pure.mjs`](core/pure.mjs)，覆盖 Android 与 Linux / macOS / Windows 桌面三端，统一「游玩 / 创作 / 写作」三态体验并内置多语言界面架构。现有 Tauri 2 桌面工坊归属 **0.x（`v0.8.x`）** 阶段。

## 文档导航

| 你想做什么 | 推荐阅读 |
|---|---|
| 开始游玩 | [交互式游玩 Skill（`ygg-play`）](skills/ygg-play/SKILL.md) / [`ygg play` 命令参考](docs/参考/命令.md#play) |
| 使用 Yggdrasill Studio（0.x） | [Yggdrasill Studio 文档](app/README.md) |
| 创作世界 | [作者指南](docs/作者指南.md) / [官方 Skill 说明](skills/README.md) |
| 查阅写作规范 | [写作规范](docs/写作规范.md) |
| 阅读规范正本 | [规范正本](docs/README.md) |
| 查阅命令行参考 | [参考：命令](docs/参考/命令.md) |
| 使用离线作者视图 `ygg view` | [作者视图文档](view/README.md) |
| 导出至 SillyTavern | [第六章“酒馆适配”](docs/06-酒馆适配.md) / [预设说明](presets/README.md) |

## 仓库结构

```text
Yggdrasill/
├── core/              # 内核：协议、条件求值、路由、if 推演、游玩与热生长（core/play*）及零 node:* 入口 core/pure.mjs
├── checker/           # 静态检查与抽样检查器（含零 node:* 纯逻辑 checker/core.mjs）
├── cli/               # 命令行入口（ygg.mjs，14 个全英文参数子命令与 cli/play/ 子模块）
├── view/              # 本地离线作者视图服务端与前端页面（ygg view）
├── studio-ui/         # 0.x Yggdrasill Studio 共享前端组件库
├── app/               # 0.x Yggdrasill Studio Tauri 2 桌面壳、静态网页版与离线打包引擎
├── adapter/           # SillyTavern 兼容适配运行时、打包核心（pack.mjs）、旧卡拆包（st-unpack.mjs）与冒烟脚本
├── skills/            # 14 个官方 Skill（13 个分层作者 Skill + 交互式游玩 ygg-play）与共享参考页
├── presets/           # SillyTavern 兼容出口配套补全预设（可选开箱预设）
├── templates/         # 协议文本模板
├── defaults/设定/     # 默认基础声明
├── examples/三国演义/ # 公开示例世界书（公版《三国演义》第一至三回，744 个世界书文件 + 示范外观）
├── docs/              # 规范正本、作者指南、写作规范与字段参考表
├── flake.nix          # NixOS / Nix 统一打包与开发环境入口
├── nix/               # Nix 纯沙箱构建定义（ygg 与 yggdrasill-studio）与锁文件哈希
└── test/              # 自动化测试（node:test）与内部测试夹具
```

## 测试

```bash
npm test
npm run check:docs
npm run prepare:adapter
npm run smoke:adapter
```

测试基于 Node.js 内置 `node:test`；`npm run check:docs` 校验文档相对链接、锚点与用语规范；酒馆兼容适配冒烟脚本覆盖打包清单、记账修补、更新兼容与空楼/删楼恢复等场景。

## 许可协议

本项目以 [GNU Affero General Public License v3.0（AGPL-3.0）](LICENSE) 开源发布，版权归 groundgrounder 所有，署名见 [NOTICE](NOTICE)。规范、文档、模板、示例与代码同属本仓库，采用同一许可。

- **开源使用**：任何人在遵守 AGPL-3.0 条款（包括保留版权声明，以及在分发修改版、内嵌运行时打包或通过网络服务对外提供时按 AGPL-3.0 公开对应源码）的前提下，均可自由使用、修改与分发。
- **商业授权**：如需将本项目代码、工具或运行时用于闭源软件、闭源在线平台/服务或其他无法满足 AGPL-3.0 开源义务的商业用途，请通过本仓库 Issues 或联系版权人 `groundgrounder` 另行获取书面商业授权。
- **历史版本**：许可变更自变更提交起对后续版本生效；变更提交之前的历史提交仍保留其发布时的 Apache-2.0 授权。
