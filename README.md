# Yggdrasill

**创造故事，创造世界。**

Yggdrasill 是基于开放纯文本世界书的 AI 写作与游玩工作台，把时间线、地点层级、人物阶段与事件因果交给确定性引擎管理，让 AI 在同一套世界里自由写作与游玩而不前后矛盾。工作台支持 macOS, Linux, Windows, Android, iOS 客户端与命令行使用，采用 `AGPL-3.0-only` 开源许可。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/workbench-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/workbench-light.png">
  <img alt="Yggdrasill 桌面端实机界面（公版示例《三国演义·第一至三回》）" src="docs/assets/workbench-light.png">
</picture>

公版示例《三国演义·第一至三回》桌面端实机界面：左侧展示游玩当前状态与存档，右侧为写作与游玩双分屏（[亮色界面](docs/assets/workbench-light.png)、[暗色界面](docs/assets/workbench-dark.png)）。

仓库内置公版示例《三国演义·第一至三回》（[`examples/三国演义/`](examples/三国演义/)），包含 744 个世界书文件、约 15.7 万字符。在开局方案 `榜前长叹`、地点 `涿县`、在场角色 `刘备` 与 `张飞` 条件下运行上下文抽取，单轮仅送入约 9,344 字符（约占全库 6%），按需加载当前时空与在场人物信息。

## 核心能力

- **写作**：按章节与分支故事线推进长篇正文，依据当前时间与角色视角过滤未发生剧情，运行防吃书检查排查设定冲突。章末可将新角色、新条目与新事件同步回世界书，也可从任意章节直接进入游玩，或导出 Markdown, TXT, EPUB 3 文件。
- **游玩**：支持从零设定开玩，或挂载既有世界书与角色卡开局。引擎自动追踪角色位置与事件推进，支持随时撤销改动与多存档切换；一局结束后，可将整局经历改编成章节，或导出为新的标准世界书。
- **世界书**：角色档案、地点层级、事件因果与多条故事线全部保存为开放纯文本文件。角色档案随事件推进切换阶段，改写上游节点后冲突下游自动截断；单轮上下文按当前时空与在场人物动态抽取，长度与世界总规模解耦。
- **SillyTavern 导出**：可选扩展模块，按需将世界书离线打包为增强角色卡，或将成品卡还原为本地作品。在 SillyTavern 中游玩时，可选导入仓库附带的「可选开箱预设」[`presets/yggdrasill.json`](presets/yggdrasill.json)，详见[预设说明](presets/README.md)与[第六章「酒馆适配」](docs/06-酒馆适配.md)。

## 快速上手

### 客户端

面向桌面端与移动端创作者。打开应用并在设置中填写模型接口后，即可在同一工作台内写作、游玩、浏览 5 大世界视图（`事件树`、`关系图`、`角色档案`、`分支推演`、`上下文预览`），并离线调用内置 AI 助手与全部 15 项官方技能。本地构建与运行步骤见 [`client/README.md`](client/README.md)。

### 命令行

面向终端用户与外部 AI Agent，需 Node.js >= 20。安装 `ygg` 命令行工具后，可按需从官方技能仓 [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills)（`v0.2.1`，15 项技能）安装 Agent Skills：

```bash
# 全局安装命令行工具
npm install -g github:groundgrounder/Yggdrasill

# Nix 用户安装方式
nix profile add github:groundgrounder/Yggdrasill

# 为 AI Agent 安装全套官方技能
npx skills add groundgrounder/yggdrasill-skills
```

常用入口如下：

- **写作**：使用 `ygg novel` 管理卷章、分支故事线、防吃书检查、设定同步与导出，详见「[写作目录参考](docs/参考/小说.md)」与 [`ygg novel` 命令参考](docs/参考/命令.md#novel)。
- **游玩**：使用 `ygg play` 从零开局或载入世界书与角色卡，支持多存档、撤销改动与导出世界书，详见 [`ygg play` 命令参考](docs/参考/命令.md#play)。
- **构筑**：使用 `ygg check`, `ygg if`, `ygg context` 校验世界书、推演分支影响并核对单轮抽取预算，详见[作者指南](docs/作者指南.md)。
- **打包**：使用 `ygg pack` 与 `ygg unpack` 导出或还原 SillyTavern 增强角色卡，详见[第六章「酒馆适配」](docs/06-酒馆适配.md)。

## 文档导航

| 用途 | 文档 |
|---|---|
| 构建与运行全平台客户端 | [客户端文档](client/README.md) |
| 查阅客户端界面设计基线 | [客户端设计规范](client/DESIGN.md) |
| 了解长篇写作目录与导出格式 | 「[写作目录参考](docs/参考/小说.md)」 |
| 查阅全部命令行用法与参数 | [命令参考](docs/参考/命令.md) |
| 借助 AI 构筑与维护世界书 | [作者指南](docs/作者指南.md) |
| 了解世界书文本写法约定 | [写作规范](docs/写作规范.md) |
| 查阅世界书规范正本与机制 | [规范正本](docs/README.md) |
| 安装官方 AI Agent 技能集 | [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills) |
| 导出至 SillyTavern（可选扩展） | [第六章「酒馆适配」](docs/06-酒馆适配.md)、[预设说明](presets/README.md) |

## 仓库概览

```text
Yggdrasill/
├── core/              # 确定性核心引擎（协议、条件求值、路由、分支推演、游玩与写作）
├── checker/           # 静态检查与抽样检查器
├── cli/               # ygg 命令行工具与子命令模块
├── client/            # 全平台原生客户端（桌面端与移动端工作台）
├── adapter/           # SillyTavern 兼容导出扩展、打包解包与冒烟脚本
├── presets/           # SillyTavern 可选对话补全预设
├── examples/三国演义/ # 公版示例世界书（744 个世界书文件）
├── docs/              # 规范正本、作者指南、写作规范与参考表
└── test/              # 自动化测试套件
```

```bash
npm test
npm run check:docs
npm run prepare:adapter
npm run smoke:adapter
```

上述命令用于运行核心引擎测试、全仓文档校验与酒馆导出冒烟测试。客户端的构建与测试命令见 [`client/README.md`](client/README.md)。

## 许可协议

本项目以 [GNU Affero General Public License v3.0（`AGPL-3.0-only`）](LICENSE) 开源发布，版权归 `groundgrounder` 所有，署名与声明见 [NOTICE](NOTICE)。规范、文档、客户端、模板、示例与代码同属本仓库，采用同一许可。

- **开源使用**：任何人在遵守 `AGPL-3.0-only` 条款（包括保留版权声明，以及在分发修改版、内嵌运行时打包或通过网络服务对外提供时按 `AGPL-3.0-only` 公开对应源码）的前提下，均可自由使用、修改与分发。
- **商业双许可**：如需将本项目代码、工具、客户端或运行时用于闭源软件、闭源商业发行或闭源在线平台服务，请通过本仓库 Issues 或联系版权人 `groundgrounder` 另行获取书面商业授权。
- **创作者作品版权免责声明**：使用 Yggdrasill 工具创作的书稿正文、世界书、角色档案、事件设定、剧本、大纲及其他用户原创或整理作品，其版权与许可完全归创作者本人所有，不受本仓库 `AGPL-3.0-only` 许可证约束。
- **历史版本**：许可变更自变更提交起对后续版本生效；变更提交之前的历史提交仍保留其发布时的 Apache-2.0 授权。
