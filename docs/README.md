# Yggdrasill 文档

本目录是 Yggdrasill 文档体系正本。按受众与阅读深度，文档分为四层：入门指南、世界书构筑、引擎机制、参考手册。

官方 AI Agent 技能集（`v0.3.3`，共 16 项技能，含可选 `ygg-map`）独立维护于 [`groundgrounder/yggdrasill-skills`](https://github.com/groundgrounder/yggdrasill-skills)。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/vis-doc-map-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="assets/vis-doc-map-light.svg">
  <img alt="Yggdrasill 四层文档阅读导览图" src="assets/vis-doc-map-light.svg" width="100%">
</picture>

## 入门指南

面向初次体验与日常写作、扮演的创作者。

| 文件 | 内容 |
|---|---|
| [快速上手](快速上手.md) | 下载客户端或配置外部 AI Agent，快速完成第一轮创作 |
| [创作指南](创作指南.md) | 作品目录布局、写作工作流、扮演工作流、创作规范、空间地图与双向联动 |

## 世界书构筑

面向搭建、检查与长期维护结构化世界书的创作者。

| 文件 | 内容 |
|---|---|
| [作者指南](作者指南.md) | 分层构筑世界书的协作流程、审树门禁、局部修订与可选 SillyTavern 导出 |
| [写作规范](写作规范.md) | 世界书文本措辞、条目粒度、角色档案、事件结构与状态分工 |

## 引擎机制

面向希望理解确定性世界状态引擎与兼容导出机制的读者。

| 文件 | 内容 |
|---|---|
| [00-概述](00-概述.md) | Yggdrasill 解决的问题、核心做法与项目现状 |
| [01-世界书](01-世界书.md) | 运行时读写、五层结构、声明与目录约定 |
| [02-角色](02-角色.md) | 角色组、版本、能力、档案、初始化与玩家 |
| [03-事件](03-事件.md) | 时间、门槛、分支、变化、确认、事件树、事件串、`if` 线与开局 |
| [04-协议](04-协议.md) | 本局状态、求值、求解、封卷、写入、命令、排斥与抽样 |
| [05-路由](05-路由.md) | 上下文、在场角色、提及、条目、经历、候选、渲染与审计 |
| [06-酒馆适配](06-酒馆适配.md) | SillyTavern 兼容导出可选扩展（模型分工、一轮时序、后台状态更新、打包、开局、楼层记录与兼容升级） |

## 参考手册

面向按字段、规则、术语与命令行参数查表的读者。

- [世界书](参考/世界书.md)：目录、文件、ID、声明、字段写法、措辞检查、模板、出处记录与暂存清单
- [角色](参考/角色.md)：能力维度、技能可用、角色组、版本、档案项、基本信息与角色印象
- [事件](参考/事件.md)：事件、分支、条件、变化、角色位置、事件串、开局选项与开局方案
- [协议](参考/协议.md)：本局骨架、事件有效状态、命令、封卷、排斥检查与抽样
- [路由](参考/路由.md)：上下文、输出字段、审计、运行参数与包裹标签
- [写作目录参考](参考/%E5%B0%8F%E8%AF%B4.md)：`小说/` 目录布局、自然排序、YAML Frontmatter、注释剥离与 `ygg novel` 12 个子动作契约
- [规范与扮演参考](参考/规范与扮演.md)：`规范/` 预设池、三级继承顺序、SillyTavern 预设导入清洗规则、扮演存档结构与行动选项剥离规则
- [检查规则](参考/检查规则.md)：检查器规则名、命令行错误码、协议与适配层错误码
- [命令参考](参考/命令.md)：16 个 `ygg` 子命令（含 [`ygg play`](参考/命令.md#play)、[`ygg novel`](参考/命令.md#novel)、[`ygg norms`](参考/命令.md#norms)、[`ygg map`](参考/命令.md#map)）、打包解包与按级编辑清单
- [术语](术语.md)：各部分共用的术语与统一用语
- [客户端文档](../client/README.md)：Flutter 与 Rust 全平台工作台架构、内置 AI 助手与本地自检命令
- [预设说明](../presets/README.md)：SillyTavern 可选对话补全预设 `presets/yggdrasill.json` 的核心提示与可选模块

## 可视化文档站

可在线访问 [`https://groundgrounder.github.io/Yggdrasill/`](https://groundgrounder.github.io/Yggdrasill/)，在浏览器中浏览文档星图、作品沙盘、命令矩阵与双主题阅读界面。

也可在仓库根目录执行以下命令，生成离线可交互的本地副本（输出至 `build/docs-site/index.html`，双击即可在浏览器中查看，不写入外部 CDN 依赖）：

```sh
npm run build:docs-site
node scripts/build-docs-site.mjs --check
```

`build/` 已在 `.gitignore` 中忽略，不会进入版本控制。
