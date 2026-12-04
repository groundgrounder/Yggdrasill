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

1. 用 `ygg play context <saveId> --input-file <玩家输入文件>` 读取本轮叙事上下文。
2. 按 [叙事准则](references/narrative-rules.md) 写纯正文，存为文本文件供记账。正文以玩家当下所见所知为限。
3. 将存档 ID、输入文件、正文文件和存档目录交给独立子代理 `ygg-bookkeeper`。按 [子代理定义](references/bookkeeper-agent.md) 拉取专有提示、生成 JSON 并提交。候选事件和未到剧情只交给记账子代理。
4. 提交成功后向玩家发送先前写好的纯正文。记账提交失败时，先由子代理按错误修正记账结果，再重试同一楼层。遇到无法修正的障碍时，在场外说明存档进度。

## 场外操作

- `ygg play list` 列出存档，`ygg play status <saveId>` 查询进度。
- `ygg play undo <saveId> --to <楼层>` 回到指定楼层，省略 `--to` 回退一轮。撤销会同时还原状态、聊天和对应楼层的热生长条目。
- `ygg play check <saveId>` 检查本局世界书并运行抽样。

## 导出续章

执行 `ygg play export <saveId> --out <新项目目录>`，输出标准世界书和带续章方案的卡面。用 `--plan-id <ID>` 指定方案名，`--adopt-player` 将自建玩家收为角色组，`--promote-events` 将动态事件转为预设，`--pack` 同时输出成品 JSON 角色卡。读取导出摘要与警告，再把输出路径交给玩家。
