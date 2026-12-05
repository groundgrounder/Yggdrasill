---
name: ygg-play
description: 世界树·游玩（交互式游玩）：用世界树主持角色扮演、从零建立热生长沙盒、挂载世界树卡或快速转换普通 SillyTavern 角色卡开玩、管理存档与导出续章。玩家要求开局、导卡试玩、继续剧情、查询存档、撤销或固化游玩进度时使用。
---

# 世界树·游玩

所有命令使用 `ygg play ...`。若 `ygg play` 报命令不存在，优先提示玩家运行 `npm install -g github:groundgrounder/Yggdrasill`（或询问玩家本地已克隆的仓库路径后使用 `node <世界树仓库>/cli/ygg.mjs play ...`），**严禁臆猜本地仓库路径**。固定本局的工作目录或在每条命令中指定同一个 `--saves-dir <目录>`，并确认正在使用的存档 ID。默认存档目录是当前目录下的 `saves/`，也可设 `YGG_PLAY_SAVES_DIR`。

## 零预设开局

先和玩家确认世界背景、开局日期、扮演方式、开场场景及游玩偏好：
- **文风、人称与篇幅**：提供常见直观参考（如冷峻简练、轻小说对话感、电影感慢节奏、古风古典、克制悬疑、轻松群像，或自由描述）；
- **是否启用旁白角色**：默认关闭；开启时约定称呼/身份、性格立场与说话口吻；
- **结尾行动选项**：告知默认开启，游玩中随时可说“关闭/打开选项”切换。

用 [沙盒规格与普通酒馆卡快转](references/sandbox-spec.md) 写 `spec.json`（将确认好的偏好写入顶层 `游玩偏好`，或通过 `--prefs` / `ygg play config <saveId>` 持久化），执行 `ygg play sandbox-init <saveId> --spec spec.json`。沙盒自动启用热生长。把开场白作为故事起点，读取本局上下文后续写。

## 挂载既有世界书、世界树卡或快转普通酒馆卡

拿到外部 `.png`/`.json` 角色卡、独立世界书或项目目录时，先执行 `ygg play inspect <来源>`（附带独立世界书时加 `--lorebook <世界书文件>`；世界书较大或输出截断时加 `--out <saves-dir>/.tmp/inspect-<名称>` 落盘按需读取）：

- **`kind` 为 `yggdrasill-card` 或 `yggdrasill-project`**：向玩家展示可选开局方案、世界线与可扮演角色，并简短确认**文风、人称与篇幅**（默认沿用原卡文风，也可覆盖）、**是否启用旁白角色**（默认关闭；开启时约定称呼/身份、性格立场与说话口吻），同时告知**结尾行动选项默认开启**（随时可切换）。经确认后执行 `ygg play card-init <saveId> --source <目录或世界树卡文件>`（可附 `--prefs <json或文件>`，或在开局后执行 `ygg play config <saveId>` 持久化）。本地目录默认只读挂载；成品卡支持 JSON 和 PNG，静态解包到存档目录。要允许本局补入新条目，加入 `--living`，本地世界书与可选配置、卡面和外观将复制到存档独立目录，新增条目按目标卡的声明填写。需要覆盖卡面默认选择时，用 `--plan`、`--worldline`、`--time`、`--roleplay` 或 `--player-spec`。无卡面的世界书需要提供有效开局时间或方案。
- **`kind` 为 `sillytavern`（普通酒馆卡快转热生长通道）**：按 [沙盒规格与普通酒馆卡快转](references/sandbox-spec.md) 清洗 HTML 状态栏、EJS、`<UpdateVariable>` 与 `{{user}}` / `{{char}}` 宏残片，将角色、世界观、开场白与核心世界书提炼为 `spec.json`，与玩家确认开局日期、扮演方式及游玩偏好（文风/人称/篇幅、是否启用旁白角色，并告知结尾行动选项默认开启）后写入 `spec.json` 的 `游玩偏好`（或传 `--prefs`），执行 `ygg play sandbox-init <saveId> --spec spec.json` 直接开热生长游玩。事后可随时用 `ygg play export` 固化为标准世界树卡；若需完整多期档案与事件树的正式重构，提示改用 `世界树·迁移`。

## 每轮游玩

1. 先执行 `ygg play context <saveId>`（可传 `--input <文本>` 或临时 `--input-file <玩家输入文件>`；加 `--json` 可同时读到 `preferences`）读取本轮叙事上下文。若返回 `stage: "pending"`，说明上一轮尚未结算：后台记账仍在运行时先等待其完成；若上次中断或失败，先补结该 `pending`（或经玩家同意执行 `ygg play stage <saveId> --clear` 放弃草稿），再重新拉取上下文。
2. 按 [叙事准则](references/narrative-rules.md) 写出纯剧情正文，以玩家当下所见所知为限。将正文暂存到 `<saves-dir>/.tmp/<saveId>/draft.txt`（不写入存档本体目录），再执行 `ygg play stage <saveId> --narration-file <正文文件>`（附 `--input` 或 `--input-file`）登记待结算楼层并取得固定路径。
3. 使用宿主内置通用子代理承担逻辑角色 `ygg-bookkeeper` 完成记账，候选事件、未到剧情和动态伏笔只交给记账侧：
   - **严禁**在 `.agents/agents/` 创建自定义 Agent 定义文件，也**严禁**调用自定义 Agent 定义工具（如 `define_subagent`），以避免额外额度倍率与宿主不兼容。
   - **异步内置子代理（首选，如 Antigravity / Codex）**：在后台派发宿主内置通用子代理——Antigravity 直接调用内置 `self` 子代理并默认继承当前模型（`inherit`），不要盲目强制指定 `flash`（避免宿主将其映射到非预期的高消耗模型），仅在明确确认更便宜的轻模型档位时才切换；Codex 使用内置子代理并发后台执行——将 [记账子代理说明](references/bookkeeper-agent.md)、工作目录、存档 ID、存档目录与 `stage` 返回路径交给它，**不等待其返回**。
   - **仅同步子代理宿主**：仍使用宿主内置通用子代理同步完成 `commit`。
   - **无子代理宿主**：在场外告知玩家后按串行流程兜底，严守防剧透边界。
4. 派发完成后，**立刻将先前写好的纯剧情正文原样发给玩家**，再依本局 `preferences.turnOptions`（可从 `context` 直接读到）收尾：
   - **开启（默认）**：向玩家输出纯净正文后，在正文之外给出 2–4 个不同方向的简短行动参考（覆盖推进、试探、沉默/观望或另行其事，严格基于玩家已感知信息、零剧透）——**优先调用宿主原生提问交互工具**（支持多选与自定义自由输入的提问控件）；无原生提问工具的宿主在正文外以明显场外分隔（如 `---`）附极简提示并注明可自由输入；选项**绝不写入 `draft.txt` 与存档**。
   - **关闭**：输出纯净正文后直接结束本轮，不调用提问工具也不附场外选项。
5. **后台唤醒回执规则**：收到后台记账子代理完成通知时，依然**严禁续写剧情**；提交成功时直接原样输出记账子代理回传的 `落档回执`（例如 `（已落档 · 第 3 楼 · 甲龙历407年04月03日 · 阿斯拉王国·菲托亚领·布耶纳村 · 格雷拉特家客厅）`，无细分场景或场景与地标相同时只到多层级地点链）；提交失败时在后台指示子代理按错误重试，仅在无法自行修复时在场外说明存档进度。
6. **长局无损换脑**：存档与聊天全在磁盘。连续游玩约 20–30 轮上下文变厚时，可随时压缩会话或新开会话继续同一存档 ID。

## 场外操作

- `ygg play list` 列出存档，`ygg play status <saveId>` 查询进度；存在未结算暂存时两者都会显示挂起的 `pending` 状态。
- `ygg play cast <saveId> [--role <角色>] [--present] [--json]` 只读查看玩家、当前在场及已出场角色的动态状态（档案期、年龄、地点链、体貌变化、能力、技能、装备与关系/好感等本局变量，严格零剧透）。平时正文不附状态栏；玩家场外要求查看角色信息时调用该命令展示。
- `ygg play config <saveId> [--options on|off] [--style <文本>] [--style-preset <预设>] [--pov <人称>] [--length <篇幅>] [--clear-style] [--narrator on|off] [--narrator-name <称呼>] [--narrator-role <身份>] [--narrator-traits <性格立场>] [--narrator-voice <口吻>] [--clear-narrator] [--prefs <json或文件>]` 随时查看或局部修改本局游玩偏好（文风、结尾行动选项开关与旁白角色设定），仅更新 `session.json`、不污染世界书且不受 `pending` 阻塞；玩家口头提出调整时由主代理直接调用持久化。
- `ygg play stage <saveId> --clear` 清除未结算的暂存草稿与临时目录。
- `ygg play undo <saveId> --to <楼层>` 回到指定楼层，省略 `--to` 回退一轮。撤销会同时还原状态、聊天、对应楼层的热生长条目，并自动清理挂起的 `pending`。
- `ygg play check <saveId>` 检查本局世界书并运行抽样。

## 导出续章

执行 `ygg play export <saveId> --out <新项目目录>`，输出标准世界书和带续章方案的卡面。用 `--plan-id <ID>` 指定方案名，`--adopt-player` 将自建玩家收为角色组，`--promote-events` 将动态事件转为预设，`--pack` 同时输出成品 JSON 角色卡。读取导出摘要与警告，再把输出路径交给玩家。
