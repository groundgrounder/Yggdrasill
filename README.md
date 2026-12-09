# Yggdrasill

基于结构化世界书的 AI 写作与游玩工作台。Yggdrasill 将时间线、地点层级、人物分期与事件因果交给纯 JS 确定性引擎维护，防止长篇创作前后冲突，让创作者与 AI 专注叙事本身。

- **双态工作台**：写作与游玩共用同一份纯文本世界书。创作者既可以从一句灵感开始游玩并导出标准世界书，也可以在长篇写作中按故事线与章节推进正文，随时从任意一章进入游玩寻找灵感。
- **确定性世界书**：角色档案、地点层级、事件因果与多条故事线均为开放纯文本 YAML 与 TXT 文件。每轮按当前时间、地点链、在场角色与字符预算动态抽取上下文，避免提前泄露未发生剧情，并支持撤销改动与导出续章。
- **全平台客户端**：[`client/`](client/README.md) 基于 Flutter 与 Rust（`flutter_rust_bridge`, `rquickjs`, `rustls`）直接运行纯 JS 内核 [`core/pure.mjs`](core/pure.mjs)，提供桌面端（macOS, Linux, Windows）与移动端（Android, iOS）统一工作台、内置双轨 Tool-Calling AI 助手与自动保存设置，并内置 `yggdrasill-skills v0.2.1` 离线资产。
- **SillyTavern 导出**：保留在主仓 `adapter/` 与 `presets/` 中，作为可选扩展将世界书离线打包为增强角色卡，不介入日常写作或游玩。

内置公版示例《三国演义·第一至三回》（[`examples/三国演义/`](examples/三国演义/)，含 744 个世界书文件、约 **15.7 万字符**、37 个角色组、45 份分期档案、80 个公共条目与 150 个事件）。在方案 `榜前长叹`、地点 `涿县`、在场角色 `刘备` 与 `张飞` 条件下运行 `ygg context`，单轮抽取约 **9,344 字符**进入上下文（约占全库 6%；44 条已发生经历选入 6 条，候选事件 1 条）。

## 快速上手

### 1. 客户端工作台

主仓 `client/` 已落地全平台客户端工作台，桌面端提供自由多窗格标签组、写作与游玩统一工具条、右侧内置 AI 助手、边改边自动保存设置以及 5 大世界视图（`事件树`、`关系图`、`角色档案`、`分支推演`、`上下文预览`），移动端提供「我的作品」书架、写作与游玩双态以及全屏 AI 助手。填入 API 配置即可离线调用内置的 `yggdrasill-skills v0.2.1` 全套技能，无需额外配置命令行。

本地构建、图标生成与测试方法见 [`client/README.md`](client/README.md)。

### 2. 命令行工具

使用命令行 `ygg` 需 **Node.js >= 20**，可全局安装：

```bash
npm install -g github:groundgrounder/Yggdrasill
```

NixOS 或 Nix 用户可通过 Flake 安装 `ygg`：

```bash
nix profile add github:groundgrounder/Yggdrasill
```

### 3. 官方技能集

官方 AI Agent 技能集独立维护于公开仓库 [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills)（当前版本 `v0.2.1`，共 15 项独立技能，按世界构筑 8 项、游玩 1 项、写作 1 项、SillyTavern 适配 5 项归组）。在任意支持 Agent Skills 的 AI Agent（如 Antigravity, Claude Code, Codex）中，可通过 `npx skills add` 安装全套或单个技能：

```bash
# 全套安装
npx skills add groundgrounder/yggdrasill-skills

# 按需单装写作或游玩技能
npx skills add groundgrounder/yggdrasill-skills --skill ygg-novel
npx skills add groundgrounder/yggdrasill-skills --skill ygg-play
```

### 4. 游玩入口

在空文件夹中安装 `ygg` 与 `ygg-play` 后，开启 AI Agent 即可直接游玩：

1. 新建用于游玩的空文件夹（例如 `dream-play`）。
2. 在该文件夹中用一句话零设定开玩，或导入已有世界书与角色卡（兼容世界树成品卡与普通 SillyTavern 角色卡）直接开局。
3. 游玩中可随时调整文风、查看不含剧透的角色状态、撤销回退，或运行 `ygg play export` 将整局经历与新增角色、地点、事件导出为标准世界书作品。

详细用法见 [`ygg play` 命令参考](docs/参考/命令.md#play)，技能说明见 [`ygg-play` 入口](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-play/SKILL.md)。

### 5. 写作入口

在任意世界书作品中，使用 `ygg novel` 维护 `<项目目录>/小说/` 开放纯文本写作目录（与 `世界书/` 平级，打包角色卡时不纳入）：

- `ygg novel init`, `new`, `branch`, `list`：按文件系统自然数字序管理卷、章、多场景与分支故事线。
- `ygg novel context`, `check`：按章节 YAML Frontmatter 封卷路由，剥离锚点后的未来事件并过滤非当前视角私密信息，执行 5 类确定性防吃书检查并生成审校提示词。
- `ygg novel sync-prompt`, `sync-apply`：章末提炼新角色、新条目与动态事件，经 `checkWorldbookCore` 复检 0 错误后同步回 `世界书/`。
- `ygg novel play` 与 `ygg novel adapt`：从任意章节创建真实 `ygg play` 游玩存档，或将游玩记录改编为带 `来源存档` 溯源的标准章节 `.md`。
- `ygg novel export`：导出剥离作者注释的 Markdown, TXT 或无外部依赖的合规 EPUB 3 文件。

详细契约见「[写作目录参考](docs/参考/小说.md)」与 [`ygg novel` 命令参考](docs/参考/命令.md#novel)。

### 6. 世界构筑

使用 `ygg-guide`（创作引导）与其余 7 项世界构筑技能，可从轻量原创起步，也可按 `0→4b` 分层流程搭建长篇世界书：

1. 新建作品文件夹（例如 `my-world`），安装 `ygg` 与全套官方技能。
2. 在作品文件夹中启动 AI Agent，先由 `ygg-guide` 检查进度并规划后续步骤。
3. 随时运行 `ygg check` 做静态检查与抽样，用 `ygg if` 推演分支影响面，用 `ygg context` 核对单轮路由与预算。

完整实战流程见[作者指南](docs/作者指南.md)。

### 7. SillyTavern 导出

如需将世界书导出为可在 SillyTavern 离线游玩的增强角色卡（不含酒馆原生世界书，不改动全局列表，支持声明式外观主题与导出进度），可在克隆本仓库并执行 `npm ci` 后（或通过 Nix 安装）运行 `ygg pack <项目目录>`；已有世界树成品卡（JSON 或 PNG）可用 `ygg unpack <角色卡文件> -o <输出目录>` 纯静态还原为本地作品目录。

在 SillyTavern 中游玩时，可选导入本仓库附带的「可选开箱预设」[`presets/yggdrasill.json`](presets/yggdrasill.json)；若沿用自有预设，请关闭要求模型输出变量或状态块的规则，避免与后台状态更新冲突。详细说明见[第六章「酒馆适配」](docs/06-酒馆适配.md)与[预设说明](presets/README.md)。

## 核心机制

- **事件树**：事件按时间窗口、门槛与排斥构成因果网络，所有故事线与 `if` 线共用同一结构，改写上游节点后冲突下游自动截断。
- **角色档案**：角色档案随关键事件与世界线推进自动切换，人物设定不会停留在开局快照。
- **动态路由**：每轮仅按当前时间、地点链、在场角色与最近提及抽取内容；在场角色载入当前分期完整档案，未到场角色只保留基本称呼，世界规模与单轮上下文长度解耦。
- **状态分离**：叙事模型专注正文输出，不夹带状态更新规则；后台状态更新独立于对话历史（可指定独立后台模型），提炼变更并经协议逐条校验后保存，状态按命令确定性重放，支持回退与分级兼容升级。
- **续章导出**：支持从零设定开玩，在游玩中记录新角色、地点、势力与事件，并导出为标准纯文本世界书。

## 文档导航

| 需求 | 推荐文档 |
|---|---|
| 安装官方 Agent Skills（全套或按板块） | [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills) |
| 构建与测试全平台客户端（`client/`） | [客户端文档](client/README.md) |
| 客户端界面与交互设计基线 | [客户端设计规范](client/DESIGN.md) |
| 长篇写作、防吃书检查与多格式导出 | 「[写作目录参考](docs/参考/小说.md)」、[`ygg novel` 命令参考](docs/参考/命令.md#novel) |
| 游玩工作流与存档命令 | [`ygg play` 命令参考](docs/参考/命令.md#play)、[`ygg-play` 入口](https://github.com/groundgrounder/yggdrasill-skills/blob/main/skills/ygg-play/SKILL.md) |
| 构筑与维护世界书 | [作者指南](docs/作者指南.md)、[写作规范](docs/写作规范.md) |
| 规范正本与字段参考 | [规范正本](docs/README.md)、[命令参考](docs/参考/命令.md) |
| 导出至 SillyTavern（可选扩展） | [第六章「酒馆适配」](docs/06-酒馆适配.md)、[预设说明](presets/README.md) |

## 仓库结构

```text
Yggdrasill/
├── core/              # 内核：协议、条件求值、路由、if 推演、游玩（core/play*）、写作（core/novel*）及纯 JS 入口 core/pure.mjs
├── checker/           # 静态检查与抽样检查器（含零 node:* 纯逻辑 checker/core.mjs）
├── cli/               # 命令行入口（ygg.mjs，14 个全英文参数子命令与 cli/play/、cli/novel/ 子模块）
├── client/            # v1.0.0 全平台原生客户端（Flutter + Rust / QuickJS，内置 AI 助手与 yggdrasill-skills v0.2.1）
├── adapter/           # SillyTavern 兼容适配运行时（可选扩展）、打包解包与冒烟脚本
├── presets/           # SillyTavern 兼容出口配套补全预设（可选）
├── templates/         # 协议文本模板
├── defaults/设定/     # 默认基础声明
├── examples/三国演义/ # 公开示例世界书（公版《三国演义》第一至三回，744 个世界书文件与示范外观）
├── docs/              # 规范正本、作者指南、写作规范与字段参考表
├── flake.nix          # NixOS / Nix 打包（ygg CLI）与开发环境入口
├── nix/               # Nix 纯沙箱构建定义（ygg）与锁文件哈希
└── test/              # 自动化测试（node:test）与内部测试夹具
```

## 本地测试

```bash
npm test
npm run check:docs
npm run prepare:adapter
npm run smoke:adapter
```

测试基于 Node.js 内置 `node:test`。`npm run check:docs` 校验全仓 Markdown 相对链接、锚点、术语规范与隐私路径；`npm run smoke:adapter` 覆盖打包清单、状态修补、兼容升级与空楼删楼恢复等场景。客户端 Rust 与 Flutter 测试见 [`client/README.md`](client/README.md)。

## 许可协议

本项目以 [GNU Affero General Public License v3.0（`AGPL-3.0-only`）](LICENSE) 开源发布，版权归 `groundgrounder` 所有，署名与声明见 [NOTICE](NOTICE)。规范、文档、客户端、模板、示例与代码同属本仓库，采用同一许可。

- **开源使用**：任何人在遵守 `AGPL-3.0-only` 条款（包括保留版权声明，以及在分发修改版、内嵌运行时打包或通过网络服务对外提供时按 `AGPL-3.0-only` 公开对应源码）的前提下，均可自由使用、修改与分发。
- **商业双许可**：如需将本项目代码、工具、客户端或运行时用于闭源软件、闭源商业发行或闭源在线平台服务，请通过本仓库 Issues 或联系版权人 `groundgrounder` 另行获取书面商业授权。
- **创作者作品版权免责声明**：使用 Yggdrasill 工具创作的书稿正文、世界书、角色档案、事件设定、剧本、大纲及其他用户原创或整理作品，其版权与许可完全归创作者本人所有，不受本仓库 `AGPL-3.0-only` 许可证约束。
- **历史版本**：许可变更自变更提交起对后续版本生效；变更提交之前的历史提交仍保留其发布时的 Apache-2.0 授权。
