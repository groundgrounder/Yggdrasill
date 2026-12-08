# Yggdrasill 世界树

**AI 小说工作台 · 属于每个人的造梦工具**——以结构化、确定性的「世界书」承载时间线、空间层级、人物分期与因果分支，将状态记忆交给纯 JS 确定性引擎，把叙事、灵感与表演彻底还给创作者和 AI。

- **双引擎平权（游玩 ⇄ 写作）**：**沉浸游玩 / 角色扮演**与**长篇小说写作**共享同一套确定性世界书底座，形成双向创作飞轮——既可以从一句灵感零预设热生长开玩、把碰撞出的角色关系与名场面沉淀成设定与正文，也可以在长篇写作中严守时间线与人物分期、防止前后吃书，随时从某一章切出平行分支试戏找灵感。
- **确定性世界书底座**：人物分期、地点层级、事件因果与平行世界线均为开放的纯文本 YAML/TXT 文件；每轮按当下时间、地点链、在场者与预算动态路由上下文，不提前剧透未发生内容，支持任意节点无损回滚与续章固化。
- **全平台客户端底座（`v1.0.0`）**：基于 **Flutter + Rust（`flutter_rust_bridge` + `rquickjs` + `rustls`）** 原样运行单一事实源纯 JS 内核 [`core/pure.mjs`](core/pure.mjs)，面向 Android 与 Linux / macOS / Windows 桌面端演进统一工作台（详见 [`client/README.md`](client/README.md)）。
- **SillyTavern 兼容导出（可选小特性）**：保留在主仓 `adapter/` 与 `presets/` 中，按需将世界书离线打包为增强角色卡，不主导产品定位与日常创作流程。

内置公版示例《三国演义·第一至三回》（[`examples/三国演义/`](examples/三国演义/)，744 个世界书文件、总计约 **15.7 万字符**，含 37 个角色组、45 份分期档案、80 个公共条目、150 个事件），开局一轮 `ygg context`（方案 `榜前长叹`，地点 `涿县`，在场 `刘备`、`张飞`）仅抽取约 **9,344 字符**进入上下文（约占全库 6%；44 条已发生经历筛选 6 条，候选 1 条）。

## 快速上手

官方 AI Agent Skills 独立维护于公开仓库 [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills)（按「世界构筑 / 沉浸游玩 / 小说写作（规划中）/ SillyTavern 可选适配」四大板块归组）。以下命令行与 Skill 流程需 **Node.js >= 20**。

### 1. 沉浸游玩（从玩找灵感、热生长建世界）

在任意支持 Agent Skills 的 AI Agent（如 Antigravity、Claude Code、Codex 等）中即可零门槛开玩：

1. 新建一个专门用于游玩的空文件夹（例如 `dream-play`）。
2. 在该文件夹中打开终端，安装 `ygg` CLI 并单装游玩 Skill `ygg-play`：

   ```bash
   npm install -g github:groundgrounder/Yggdrasill
   npx skills add groundgrounder/yggdrasill-skills --skill ygg-play
   ```

3. 在该文件夹中打开你的 AI Agent，启用 `ygg-play` Skill。
4. 用一句话零预设热生长开玩，或导入已有世界书 / 角色卡（兼容世界树成品卡与普通 SillyTavern 角色卡）直接开局。

游玩中随时可调整文风、查看零剧透角色面板、无损撤销回退，或运行 `ygg play export` 把整局经历与新生长的角色、地点、事件一键固化为新的标准世界书项目；详见 [`ygg-play` 说明](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-play/SKILL.md)与 [`ygg play` 命令参考](docs/参考/命令.md#play)。

### 2. 长篇小说写作（与 `ygg play` 平权）

在任意世界书项目中，直接通过 `ygg novel` 维护开放纯文本的 `<项目目录>/小说/` 目录（与 `世界书/` 平级、打包酒馆卡时零污染）：

- `ygg novel init` / `new` / `branch` / `list`：按文件系统自然数字序组织卷、章、多场景与平行番外支线；
- `ygg novel context` / `check`：按章节 YAML Frontmatter 封卷路由（剥离锚点后未来事件、过滤非 POV 私密信息），并执行 5 类确定性防吃书快检与无剧透深度审校提示词生成；
- `ygg novel sync-prompt` / `sync-apply`：章末提炼新角色、新条目与动态事件并经 `checkWorldbookCore` 复检 0 错误后回写 `世界书/`；
- `ygg novel play` ⇄ `ygg novel adapt`：从小说任意一章一键拉起真实 `ygg play` 试戏存档，或将游玩楼层改编为带 `来源存档` 溯源的标准章节 `.md`；
- `ygg novel export`：一键导出剥离作者注释的 Markdown、TXT 或零外部依赖合规 EPUB 3；详见[参考：小说](docs/参考/小说.md)与 [`ygg novel` 命令参考](docs/参考/命令.md#novel)。

### 3. 世界构筑与创作校验

配合官方世界构筑 Skills，无需手写大量 YAML 即可为原创世界或改编长篇搭建并校验确定性世界书：

1. 新建项目文件夹（例如 `my-world`）。
2. 安装 `ygg` CLI（若已安装可跳过）与全套官方 Skills：

   ```bash
   npm install -g github:groundgrounder/Yggdrasill
   npx skills add groundgrounder/yggdrasill-skills
   ```

3. 在项目中打开 AI Agent，先由 `ygg-guide` 诊断阶段并分流（原创轻起步或 0→4b 完整分层构筑），逐步搭建设定、条目、事件树、角色档案与场景。
4. 随时运行 `ygg check` 离线静态检查与抽样封卷，用 `ygg if` 推演分支影响面，用 `ygg context` 核对单轮路由与预算。

NixOS / Nix 用户可直接通过 Flake 安装 `ygg` CLI：

```bash
nix profile add github:groundgrounder/Yggdrasill
```

详细实战步骤见[作者指南](docs/作者指南.md)。

### 4. 全平台客户端工作台（`client/`）

主仓 `client/` 提供基于 **Flutter + Rust / QuickJS** 的全平台客户端底座，原样嵌入 `core/pure.mjs` 内核，无需重写双份引擎。本地构建与自检方法见 [`client/README.md`](client/README.md)。

### 5. SillyTavern 兼容导出（可选小特性）

如需把世界书导出为可在 SillyTavern 离线游玩的增强角色卡（不含酒馆原生世界书，不污染全局列表，支持零外链声明式外观主题与卡内进度合流导出），可在克隆本仓库并执行 `npm ci` 后（或通过 Nix 安装）运行 `ygg pack <项目目录>`；已有世界树成品卡（JSON / PNG）可用 `ygg unpack <角色卡文件> -o <输出目录>` 纯静态还原为本地项目。

在 SillyTavern 中游玩时，可选导入本仓库附带的**可选开箱预设** `yggdrasill.json`（[`presets/yggdrasill.json`](presets/yggdrasill.json)）；若沿用自有预设，请关闭要求模型输出变量或状态块的规则，避免与后台独立记账冲突。详细说明见[第六章“酒馆适配”](docs/06-酒馆适配.md)与[预设说明](presets/README.md)。

## 核心机制

- **事件树**：事件按时间窗口、门槛与排斥构成因果网络，主线、`if` 线与平行世界线共用同一结构，改写节点后冲突下游自动截断。
- **分期档案**：角色档案随关键事件与世界线推进自动切换，人物设定不锁死在开局快照。
- **动态上下文路由**：每轮仅按当前时间、地点链、在场者与最近提及抽取内容；在场者载入当前分期完整档案，未到场者只保留基本称呼，世界规模与单轮上下文长度解耦。
- **叙事与状态解耦**：叙事侧不夹带状态更新规则、专注正文；后台独立记账不带聊天历史（可指定轻量模型），提炼变更并经协议逐条校验落盘；状态按楼层命令确定性重放，支持无损回滚与世界书更新后的分级兼容升级。
- **热生长与续章固化**：支持零预设热生长开局，在游玩中持续沉淀新角色、地点、势力与事件，并一键导出为新的标准纯文本世界书。

## 路线图

> 以下为**规划中**里程碑，不代表当前已发布功能。

- **阶段 2B · 补齐官方小说写作 Skill（`ygg-novel`）**：在 [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills) 依托主仓已落地的 `core/novel*` 与 `ygg novel` CLI，发布单入口 `ygg-novel` 与 `ygg-play` 写作双向衔接（`v0.2.0`）。
- **阶段 3 · 客户端内置 Tool-Calling Agent 与造梦工作台重塑**：在 `client/` 构建期锁版打包 `yggdrasill-skills`，落地基于 Rust 的双轨内置 Tool-Calling Agent（按需渐进式加载 Skill、原生 QuickJS 引擎工具调用、改文件前自动轮次快照一键回退），让普通用户在桌面端与移动端填好 API Key 即可零命令行使用全套造梦与写作能力。
- **阶段 4 · 全平台回归联调与 `v1.0.0` 正式发版**：完成 Android 与 Linux / macOS / Windows 桌面四端联调签收，正式发布 `Yggdrasill v1.0.0`。

## 文档导航

| 你想做什么 | 推荐阅读 |
|---|---|
| 安装官方 Agent Skills（全套或按板块） | [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills) |
| 长篇小说写作与多格式导出 | [参考：小说](docs/参考/小说.md) / [`ygg novel` 命令参考](docs/参考/命令.md#novel) |
| 沉浸游玩与热生长沙盒 | [`ygg-play` 说明](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-play/SKILL.md) / [`ygg play` 命令参考](docs/参考/命令.md#play) |
| 构筑与校验世界书 | [作者指南](docs/作者指南.md) / [写作规范](docs/写作规范.md) |
| 阅读规范正本与字段参考 | [规范正本](docs/README.md) / [参考：命令](docs/参考/命令.md) |
| 构建与测试全平台客户端（`client/`） | [客户端底座文档](client/README.md) |
| 导出至 SillyTavern（可选小特性） | [第六章“酒馆适配”](docs/06-酒馆适配.md) / [预设说明](presets/README.md) |

## 仓库结构

```text
Yggdrasill/
├── core/              # 内核：协议、条件求值、路由、if 推演、游玩（core/play*）、写作（core/novel*）及零 node:* 入口 core/pure.mjs
├── checker/           # 静态检查与抽样检查器（含零 node:* 纯逻辑 checker/core.mjs）
├── cli/               # 命令行入口（ygg.mjs，14 个全英文参数子命令与 cli/play/、cli/novel/ 子模块）
├── client/            # v1.0.0 全平台原生客户端（Flutter + Rust / QuickJS）
├── adapter/           # SillyTavern 兼容适配运行时（可选小特性）、打包/解包与冒烟脚本
├── presets/           # SillyTavern 兼容出口配套补全预设（可选开箱预设）
├── templates/         # 协议文本模板
├── defaults/设定/     # 默认基础声明
├── examples/三国演义/ # 公开示例世界书（公版《三国演义》第一至三回，744 个世界书文件 + 示范外观）
├── docs/              # 规范正本、作者指南、写作规范与字段参考表
├── flake.nix          # NixOS / Nix 打包（ygg CLI）与开发环境入口
├── nix/               # Nix 纯沙箱构建定义（ygg）与锁文件哈希
└── test/              # 自动化测试（node:test）与内部测试夹具
```

## 测试

```bash
npm test
npm run check:docs
npm run prepare:adapter
npm run smoke:adapter
```

测试基于 Node.js 内置 `node:test`；`npm run check:docs` 校验文档相对链接、锚点、用语规范与隐私路径防泄露；酒馆兼容适配冒烟脚本覆盖打包清单、记账修补、更新兼容与空楼/删楼恢复等场景。客户端 Rust 与 Flutter 测试见 [`client/README.md`](client/README.md)。

## 许可协议与创作者作品版权声明

本项目以 [GNU Affero General Public License v3.0（`AGPL-3.0-only`）](LICENSE) 开源发布，版权归 `groundgrounder` 所有，署名与声明见 [NOTICE](NOTICE)。规范、文档、客户端、模板、示例与代码同属本仓库，采用同一许可。

- **开源使用**：任何人在遵守 `AGPL-3.0-only` 条款（包括保留版权声明，以及在分发修改版、内嵌运行时打包或通过网络服务对外提供时按 `AGPL-3.0-only` 公开对应源码）的前提下，均可自由使用、修改与分发。
- **商业双许可**：如需将本项目代码、工具、客户端或运行时用于闭源软件、闭源商业发行或闭源在线平台/服务，请通过本仓库 Issues 或联系版权人 `groundgrounder` 另行获取书面商业授权。
- **创作者作品版权免责声明**：使用 Yggdrasill 工具创作的小说正文、世界书、角色档案、事件设定、剧本、大纲及其他用户原创或整理作品，其版权与许可**完全归创作者本人所有**，不受本仓库 `AGPL-3.0-only` 许可证的传染或约束。
- **历史版本**：许可变更自变更提交起对后续版本生效；变更提交之前的历史提交仍保留其发布时的 Apache-2.0 授权。
