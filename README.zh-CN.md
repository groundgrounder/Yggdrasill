<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-dark.svg">
    <img alt="Yggdrasill — 创造故事，创造世界。" src="docs/assets/hero-light.svg" width="100%">
  </picture>
</p>

<p align="right"><sub><a href="README.md">English</a></sub></p>

<p align="center">
  <a href="https://groundgrounder.github.io/Yggdrasill/#doc=docs/%E5%BF%AB%E9%80%9F%E4%B8%8A%E6%89%8B.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/card-quickstart-dark.svg"><img alt="快速上手 — 安装客户端、连接模型与初体验" src="docs/assets/card-quickstart-light.svg" width="31.8%"></picture></a>&nbsp;<a href="https://groundgrounder.github.io/Yggdrasill/#doc=docs/README.md"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/card-docs-dark.svg"><img alt="文档 — 结构图谱、创作指南与规范手册" src="docs/assets/card-docs-light.svg" width="31.8%"></picture></a>&nbsp;<a href="https://github.com/groundgrounder/yggdrasill-skills"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/card-skill-dark.svg"><img alt="Skill — 官方 AI Agent 技能库" src="docs/assets/card-skill-light.svg" width="31.8%"></picture></a>
</p>

## 项目结构

```text
Yggdrasill/
├── core/              # 确定性核心引擎（协议、条件求值、路由、分支推演、空间地图、扮演、写作与创作规范）
├── checker/           # 静态检查与抽样检查器
├── cli/               # ygg 命令行工具与世界树 MCP 服务
├── client/            # 全平台原生客户端（Flutter + Rust / QuickJS，含桌面端本机 CLI Agent 与随包 MCP）
├── adapter/           # SillyTavern 兼容导出扩展、打包解包与冒烟脚本
├── presets/           # SillyTavern 可选对话补全预设
├── examples/three-kingdoms/ # 公版中文示例世界书（《三国演义》第一至三回）与示范 SVG 空间底图
├── examples/camelot/  # 公版纯英文示例世界书（The Rise of Camelot）与示范 SVG 空间底图
├── docs/              # 快速上手、规范正本、作者指南、写作规范与参考表
└── test/              # 自动化测试套件
```

## 许可协议

本项目采用 [GNU Affero General Public License v3.0（`AGPL-3.0-only`）](LICENSE) 开源发布，署名与声明见 [NOTICE](NOTICE)。

- **开源使用**：在遵守 `AGPL-3.0-only` 条款的前提下，可自由使用、修改与分发。
- **商业双许可**：如需用于闭源软件、闭源商业发行或闭源在线服务，请通过 Issues 或联系版权人 `groundgrounder` 获取书面商业授权。
- **创作者作品版权免责声明**：使用 Yggdrasill 创作的书稿正文、世界书、角色档案、事件设定及其他原创作品，其版权与许可完全归创作者本人所有，不受本仓库 `AGPL-3.0-only` 约束。
- **历史版本**：许可变更自变更提交起对后续版本生效；变更提交之前的历史提交仍保留其发布时的 Apache-2.0 授权。
