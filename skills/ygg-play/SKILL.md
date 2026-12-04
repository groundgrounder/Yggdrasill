---
name: ygg-play
description: 用世界树主持交互式角色扮演、从零建立热生长沙盒或挂载世界书和成品卡、管理游玩存档并导出续章。玩家要求开局、继续剧情、查询存档、撤销或固化游玩进度时使用。
---

# 世界树·游玩

所有命令使用 `ygg play ...`。未全局链接时，用 `node <世界树仓库>/cli/ygg.mjs play ...`。固定本局的工作目录或在每条命令中指定同一个 `--saves-dir <目录>`，并确认正在使用的存档 ID。默认存档目录是当前目录下的 `saves/`，也可设 `YGG_PLAY_SAVES_DIR`。

## 零预设开局

先和玩家确认世界背景、开局日期、扮演方式及开场场景。用 [沙盒规格](references/sandbox-spec.md) 写 `spec.json`，执行 `ygg play sandbox-init <saveId> --spec spec.json`。沙盒自动启用热生长。把开场白作为故事起点，读取本局上下文后续写。

## 挂载既有世界书或成品卡

执行 `ygg play card-init <saveId> --source <目录或世界树卡文件>`。本地目录默认只读挂载。成品卡支持 JSON 和 PNG，静态解包到存档目录。要允许本局补入新条目，加入 `--living`，本地世界书与可选配置、卡面和外观将复制到存档独立目录。新增条目按目标卡的声明填写。需要覆盖卡面默认选择时，用 `--plan`、`--worldline`、`--time`、`--roleplay` 或 `--player-spec`。无卡面的世界书需要提供有效开局时间或方案。

## 每轮游玩

1. 先执行 `ygg play context <saveId>`（可传 `--input <文本>` 或临时 `--input-file <玩家输入文件>`）读取本轮叙事上下文。若返回 `stage: "pending"`，说明上一轮尚未结算：后台记账仍在运行时先等待其完成；若上次中断或失败，先补结该 `pending`（或经玩家同意执行 `ygg play stage <saveId> --clear` 放弃草稿），再重新拉取上下文。
2. 按 [叙事准则](references/narrative-rules.md) 写出纯剧情正文，以玩家当下所见所知为限。将正文暂存到 `<saves-dir>/.tmp/<saveId>/draft.txt`（不写入存档本体目录），再执行 `ygg play stage <saveId> --narration-file <正文文件>`（附 `--input` 或 `--input-file`）登记待结算楼层并取得固定路径。
3. 使用宿主内置通用子代理承担逻辑角色 `ygg-bookkeeper` 完成记账，候选事件、未到剧情和动态伏笔只交给记账侧：
   - **严禁**在 `.agents/agents/` 创建自定义 Agent 定义文件，也**严禁**调用自定义 Agent 定义工具（如 `define_subagent`），以避免额外额度倍率与宿主不兼容。
   - **异步内置子代理（首选，如 Antigravity / Codex）**：在后台派发宿主内置通用子代理——Antigravity 直接调用内置 `self` 子代理并优先指定轻模型 `flash`，Codex 使用内置子代理并发后台执行——将 [记账子代理说明](references/bookkeeper-agent.md)、工作目录、存档 ID、存档目录与 `stage` 返回路径交给它，**不等待其返回**。
   - **仅同步子代理宿主**：仍使用宿主内置通用子代理同步完成 `commit`。
   - **无子代理宿主**：在场外告知玩家后按串行流程兜底，严守防剧透边界。
4. 派发完成后，**立刻将先前写好的纯剧情正文原样发给玩家并结束本轮**。
5. **后台唤醒回执规则**：收到后台记账子代理完成通知时，**严禁续写剧情**；提交成功时仅输出一行极简场外回执（如 `（已落档 · 第 N 楼）`）或按宿主惯例保持静默；提交失败时在后台指示子代理按错误重试，仅在无法自行修复时在场外说明存档进度。
6. **长局无损换脑**：存档与聊天全在磁盘。连续游玩约 20–30 轮上下文变厚时，可随时压缩会话或新开会话继续同一存档 ID。

## 场外操作

- `ygg play list` 列出存档，`ygg play status <saveId>` 查询进度；存在未结算暂存时两者都会显示挂起的 `pending` 状态。
- `ygg play stage <saveId> --clear` 清除未结算的暂存草稿与临时目录。
- `ygg play undo <saveId> --to <楼层>` 回到指定楼层，省略 `--to` 回退一轮。撤销会同时还原状态、聊天、对应楼层的热生长条目，并自动清理挂起的 `pending`。
- `ygg play check <saveId>` 检查本局世界书并运行抽样。

## 导出续章

执行 `ygg play export <saveId> --out <新项目目录>`，输出标准世界书和带续章方案的卡面。用 `--plan-id <ID>` 指定方案名，`--adopt-player` 将自建玩家收为角色组，`--promote-events` 将动态事件转为预设，`--pack` 同时输出成品 JSON 角色卡。读取导出摘要与警告，再把输出路径交给玩家。
