# 更新日志

本文件记录 Yggdrasill（世界树）各版本的公开变更。

## [1.4.1] - 2027-01-01

### 新增

- 新增官方公版英文示例世界书《亚瑟王传奇·卡美洛崛起篇》（`examples/camelot/`，21 角色组、56 事件、52 条目含 12 技能与 6 件圣物、3 张分层静态 SVG 空间底图与英文主题 `camelot-illuminated`）。
- 客户端支持中英双内置示例随包：英文界面首启默认装入 *The Rise of Camelot*，中文界面首启默认装入《三国演义》，作品库支持双示例共存、互装与独立升级或重置。
- 命令行新增 `ygg migrate --to-english`（支持 `--dry-run`, `--iso-dates`, `--clean-en-ban-prefix`），用于将既有中文项目完整迁移为规范英文目录与键名结构。

### 变更

- 全栈补齐权威英文磁盘协议：项目顶层统一支持 `worldbook/`, `novel/`, `guidelines/`, `maps/`, `appearance/`, `card.yaml`, `author/`, `reference/`，世界书内部统一支持英文目录与文件名、英文 YAML 键名与内建枚举、ISO 纪年格式及英文空间时间单位（`day`, `hour`, `minute`），并通过纯 JS 边界归一化层（`core/schema-i18n.mjs`）保持既有 `v1.0` 至 `v1.4.0` 中文项目 100% 兼容读写与双语冲突拦截。
- `ygg init` 与客户端新建项目默认采用规范英文结构，并保留 `--legacy-zh` 选项用于生成旧中文结构。
- `examples/三国演义/` 迁移为规范英文骨架 `examples/three-kingdoms/`，保留全部中文文学正文与汉末纪年。
- 离线文档站双语架构沙盘、12 张机制图谱、中英文文档及内置锁定的官方技能 `yggdrasill-skills v0.4.1` 全面对齐权威英文磁盘协议。
- SillyTavern 酒馆适配更新为 67 个程序文件，程序指纹为 `a5403015ca338e1a83299a13561a9fc660cc5167ff4087685a23038b951b3960`；重新打包兼容 `v1.1.0` 至 `v1.4.0` 存档可传 `--compatible de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`。

### 修复

- 放宽检查器第 4 层自然英文 ID 命名提示规则（单词或连字符专名不再误报编码样式，含拉丁字母 ID 长度阈值放宽至 36 字符）、英文禁区否定前缀与英文口头特征长度限制，并修复英文世界书在活世界书设定更新与写作同步设定写入时的路径映射问题。
- 修复 `README.md` 与 `README.zh-CN.md` 首屏导航卡跳转对应语种文档站链接的问题。
- 修复英文世界书同时包含单双引号时，`ygg pack` 被 `esbuild` 优化为反引号模板字面量而导致 `ygg unpack` 静态校验失败的问题。

### 发布产物

- `Yggdrasill-1.4.1-macos-arm64.dmg`
- `Yggdrasill-1.4.1-macos-x64.dmg`
- `Yggdrasill-1.4.1-windows-x64.zip`
- `Yggdrasill-1.4.1-windows-x64-setup.exe`
- `Yggdrasill-1.4.1-windows-arm64.zip`
- `Yggdrasill-1.4.1-windows-arm64-setup.exe`
- `Yggdrasill-1.4.1-linux-x64.tar.gz`
- `Yggdrasill-1.4.1-linux-x64.deb`
- `Yggdrasill-1.4.1-linux-x64.rpm`
- `Yggdrasill-1.4.1-linux-arm64.tar.gz`
- `Yggdrasill-1.4.1-linux-arm64.deb`
- `Yggdrasill-1.4.1-linux-arm64.rpm`
- `Yggdrasill-1.4.1-android-arm64.apk`
- `Yggdrasill-1.4.1-android-x64.apk`
- `camelot-rise.json`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.4.0] - 2026-12-31

### 新增

- 客户端新增英文界面支持（`app_en.arb` 共 1,456 项词条），「设置」提供界面语言切换（`跟随系统`, `English`, `简体中文`）并自动保存，桌面端原生菜单同步随界面语言切换；英文界面下打开中文作品时继续保持 Linux 简体中文字形回退。
- 新增全套英文文档（`docs/en/` 共 24 篇，覆盖入门指南、世界书构筑、引擎机制第 00 至 06 章、9 篇参考手册与统一术语表）、同源生成的 14 张亮暗双主题英文 SVG 图表，以及英文工程说明（`client/README.md`, `presets/README.md`, `client/DESIGN.en.md`）；仓库根 `README.md` 切换为英文默认，原中文首页迁至 `README.zh-CN.md` 并互链。
- 离线可视化文档站（`scripts/build-docs-site.mjs`）新增顶栏 `EN / 中文` 语言切换，收录中英文各 28 篇文档（共享 `CHANGELOG.md`，共 55 篇）、双语架构沙盘、17 项命令与 16 项技能目录及按当前语言过滤的全文搜索，支持 28 对中英对应篇章原位互跳，并兼容既有 `#doc=docs/...` 中文链接自动打开中文界面。

### 变更

- 内置官方技能升级并锁定 `yggdrasill-skills v0.4.0`（16 项 `SKILL.md`、19 份英文文件名 `references/*.md` 与共享规范统一为英文权威版，指示 `Agent` 按用户对话语言回复、按作品语种撰写创作正文，`catalog.json` 提供英文默认元数据与 `i18n.zh` 中文展示字段）。
- 统一 `package.json`, `flake.nix`, `client/pubspec.yaml`, 命令行 `ygg mcp`, 随包 `yggdrasill-mcp` 及客户端内置 `Agent` 全部工具、参数与资源的 `description` 字段为纯英文。
- 内置 9 套创作规范、文风与旁白预设新增英文展示元数据与英文别名查找；扮演结尾行动选项剥离扩展支持 `Suggested actions:`, `Choices:`, `What do you do?` 等英文引导行；客户端写作续写、防吃书审校、扮演转章与零设定扮演开场提示词自动适配英文作品。
- SillyTavern 酒馆适配保持 66 个程序文件，程序指纹维持 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`，与 `v1.1.0` 至 `v1.3.9` 存档兼容；随应用提供的官方技能升级至 `v0.4.0`。

### 修复

- 修复 Linux 桌面端在 `en_US.UTF-8` 等非中文系统区域设置下，工作台等宽源码编辑器、顶部文件路径与 `Markdown` 行内及块级代码中的中日共用汉字回退命中日文 `MS Gothic` 位图字形导致粗细混排的问题。
- 修复客户端在直连深度思考模型或移动端网络波动时对话界面长时间停留在加载态且缺少反馈的问题：为模型 `HTTP` 客户端补齐连接池空闲超时、`TCP` 与 `HTTP/2` 保活以降低切后台或切网后的连接挂起风险；在直连模型通道实时推送思考过程（AI 助手接入可折叠「思考过程」面板，扮演页在正文输出前显示轻量可折叠思考提示且不写入存档与后台状态更新）；兼容上游直接返回完整 `JSON` 补全响应，拦截返回空内容或非兼容页面的测试连接误报，并确保连接失败、请求头无效与首包超时等错误稳定传回界面提示；同步修复移动端 AI 助手页面在跳去设置更新模型后返回不即时生效的问题。

### 发布产物

- `Yggdrasill-1.4.0-macos-arm64.dmg`
- `Yggdrasill-1.4.0-macos-x64.dmg`
- `Yggdrasill-1.4.0-windows-x64.zip`
- `Yggdrasill-1.4.0-windows-x64-setup.exe`
- `Yggdrasill-1.4.0-windows-arm64.zip`
- `Yggdrasill-1.4.0-windows-arm64-setup.exe`
- `Yggdrasill-1.4.0-linux-x64.tar.gz`
- `Yggdrasill-1.4.0-linux-x64.deb`
- `Yggdrasill-1.4.0-linux-x64.rpm`
- `Yggdrasill-1.4.0-linux-arm64.tar.gz`
- `Yggdrasill-1.4.0-linux-arm64.deb`
- `Yggdrasill-1.4.0-linux-arm64.rpm`
- `Yggdrasill-1.4.0-android-arm64.apk`
- `Yggdrasill-1.4.0-android-x64.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.3.9] - 2026-12-31

### 新增

- 客户端 WebDAV 云端同步升级为分层压缩包格式并支持多作品并行同步：单部作品的世界书、规范、写作章节、地图和来源资料合并压缩为独立内容包，扮演存档按存档槽位独立压缩，封面图片独立存放不重复压缩，全局 `Agent` 扩展和创作规范同样按压缩包同步，同时完整保留单文件级三方对比和冲突副本保留；推进扮演回合时仅上传变动的存档包和元数据包，不再重复上传世界书包或封面图片，开启「加密作品内容」时先完成打包压缩再整包执行加密；多部作品在同步时按最多 4 部并行传输并实时显示并行进度，首次使用新版同步时会自动读取云端旧版散文件、迁移为压缩包并清理旧散文件。
- 客户端 WebDAV 同步自动将数据存放在所填地址下的 `Yggdrasill` 子文件夹中（地址本身已以 `Yggdrasill` 结尾时自动复用，不会重复嵌套）；首次同步时若检测到上一级文件夹中存有旧版同步产生的设置、作品、规范、`Agent` 扩展和云端备份，会自动将其迁入 `Yggdrasill` 子文件夹并清理旧文件，同时保留网盘中的其他个人文件不动。

### 变更

- 客户端直连模型 HTTP 请求默认携带应用版本 `User-Agent` 标识，并在连接测试、内置 AI 助手、扮演和写作请求中自动附带按会话隔离且同一会话内保持稳定的 `x-session-id` 请求头（本地会话标识先经单向哈希处理，不外传作品名、存档名或文件路径），无需手动配置请求头即可连接要求会话标识的模型服务（如 OpenCode Go 和 Command Code）并复用多轮对话缓存。
- 客户端桌面欢迎页和移动端书架移除顶栏及空列表中的「装入《三国演义》」提示与按钮，空列表仅提示新建作品或从角色卡、世界包导入；删除全部作品后重启应用不再自动重新装入内置示例《三国演义》（保留首次初始化和新手引导打开示例，以及已存在示例卡片菜单中的「重置示例作品」操作）。
- SillyTavern 酒馆适配保持 66 个程序文件，程序指纹维持 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`，与 `v1.1.0` 至 `v1.3.7` 存档兼容；随应用提供的官方技能维持 `v0.3.5`。

### 修复

- 修复客户端在配置要求会话请求头的模型服务商（如 OpenCode Go 和 Command Code）时，因缺少会话标识请求头而在测试连接与生成请求时返回 `HTTP 400` 报错的问题（#1）。
- 修复首次上传作品中途中断并在 WebDAV 服务端留下 0 字节残片或缺少 `meta.json` 的半成品后，在本地删除该作品再点击「立即同步」会长时间卡在同步进度且报云端文件校验失败的问题：同步时会自动识别并清理云端未完成的半成品和 0 字节残片、记录本地删除墓碑以防已删作品在同步基线未完成时被重新下载，并对远端已标记删除的作品直接跳过，不再重复显示已删作品名称。

### 发布产物

- `Yggdrasill-1.3.9-macos-arm64.dmg`
- `Yggdrasill-1.3.9-macos-x64.dmg`
- `Yggdrasill-1.3.9-windows-x64.zip`
- `Yggdrasill-1.3.9-windows-x64-setup.exe`
- `Yggdrasill-1.3.9-windows-arm64.zip`
- `Yggdrasill-1.3.9-windows-arm64-setup.exe`
- `Yggdrasill-1.3.9-linux-x64.tar.gz`
- `Yggdrasill-1.3.9-linux-x64.deb`
- `Yggdrasill-1.3.9-linux-x64.rpm`
- `Yggdrasill-1.3.9-linux-arm64.tar.gz`
- `Yggdrasill-1.3.9-linux-arm64.deb`
- `Yggdrasill-1.3.9-linux-arm64.rpm`
- `Yggdrasill-1.3.9-android-arm64.apk`
- `Yggdrasill-1.3.9-android-x64.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.3.7] - 2026-12-30

### 新增

- 酒馆角色卡（`PNG` / `JSON`）导入升级为原卡全量拆包留底加四路分流建档：导入非世界树角色卡时自动在只读 `来源资料/原卡拆包/` 保存原始元信息、开场白和全部启用及停用的世界书条目（前端脚本和正则脚本仅生成轻量摘要索引），并自动区分单人角色卡和群像或主持人世界卡；世界卡不再把卡名建立为同名角色，自动隔离变量更新脚本、思维链、分析提示和状态栏美化模板，将文风指南和通用叙事规则提取至 `规范/`，从世界书中提取结构化角色（自动合并同名补充条目和未启用的角色档案）、地点（支持拆解 `JSON` 地点清单）和势力，其余启用设定按主题分卷写入 `世界书/世界概况/*.txt`，同时对写入 `世界书/` 的键值执行禁用词替换、破折号转换和单行包裹标签清理；当 `first_mes` 为前端触发标签时自动跳过并剥除 `<content>` 外壳，将多条有效 `alternate_greetings` 转换为可在「新建存档」和「调整开局」下拉切换的 `世界书/历史/开局方案/*.yaml`（不足两条有效开场白时生成 `默认开局.yaml`）。
- 在已包含世界书内容或已有扮演存档的作品中通过工作台「工具 → 导入角色卡…」导入时，新增导入前冲突预检弹窗，列出待导入内容、已有存档数量和同名冲突清单（角色、条目、世界概况键、开局方案、规范预设），提供「新建独立作品」「并入当前作品（可选跳过同名项或加后缀共存）」和「覆盖同名内容」三种处理方式；工作台顶栏作品切换菜单、原生「文件」菜单和命令面板同步新增「导入新作品…」入口。
- 客户端「导入酒馆预设」、命令行 `ygg norms import-st`（新增 `--split` 和 `--include-shell` 参数）、内置 API 模型的 AI 助手和随包 `yggdrasill-mcp` 增强酒馆预设解析和提纯：自动过滤成对或单边槽位包装条目和短回复触发桩，将状态栏、时间框、楼层总结、四选项模板和前端脚本归为默认不勾选的「酒馆外壳」，导出时自动清理外层花括号、HTML 注释、伪容器标签、列表整句引号、缺空格标题和宏替换后的中文间多余空格，实时提示代写玩家言行、人称视角、篇幅和多文风互斥冲突，并支持在直接合并模式下按「按分类拆分」一次性导出 1 份通用文本规范和多份提取了人称与篇幅元数据的独立文风预设。
- 客户端「设置」新增「创作偏好」分类，集中管理「自动通过设定变更」「动态设定提取」「结尾行动选项」三项全局开关，支持设置全局默认文本规范和默认文风（未单独配置 `规范/配置.yaml` 的作品自动继承）并在同一窗口内原位管理全局预设和导入酒馆预设；桌面端「设置 → 模型连接」的命令行 Agent 配置区同步增加「执行权限」切换。「写作」模块顶栏和移动端菜单新增「写作偏好」入口，「从扮演记录改编」弹窗新增文风预设下拉选择，内置 Agent 和 MCP 的 `ygg_novel_context` 同步读取全局预设池并在写作续写和改编提示词中注入文风预设的人称与篇幅要求。
- 扮演对话流底部的「设定变更」待审卡片新增单条「接受」「丢弃」和顶部「全部接受」原位按钮，无需打开弹窗即可完成审阅；「设定变更」面板顶部同步新增「全部接受」按钮和「自动通过」快捷开关，并对已接受条目保留事后「编辑」和「丢弃」操作。

### 变更

- 桌面端所有「打开设置」入口由全屏推页改为居中分栏模态弹窗（左侧分类栏加右侧内容区，背后工作台可实时预览主题和亮暗切换，移动端保持全屏页面）；拍平预设管理和酒馆预设导入的多层弹窗嵌套，任何入口点击「导入酒馆预设」直接唤起系统文件选择器，从「设置」「扮演偏好」「写作偏好」或「预设管理」进入子视图时统一在同一弹窗内原位切换，并在工作台「工具」面板、命令面板和原生「文件」菜单补齐「导入酒馆预设」和「预设管理」入口。
- 扮演「回退一轮」（含命令行 `ygg play undo --keep-growth` 和对应 MCP 参数）改为默认保留该轮已新增的角色、地点、势力、装备文件和设定变更记录，确认弹窗提供默认不勾选的「同时撤回本轮新增的设定变更」选项；「重新生成」自动保护已手动接受或已修改的设定变更。单作品「扮演偏好」移除重复的动态设定和结尾行动选项开关，仅保留本局文本规范、文风和旁白角色覆盖并提供直达「设置」入口；全应用规范和文风下拉菜单在「跟随作品默认」后动态标出当前生效值。
- 客户端「AI 助手」移除顶栏清空对话按钮，校准「历史会话」和「历史改动」语义图标，并将对话流内的「本轮文件改动」卡片改为默认单行折叠展示（保留行尾撤销按钮，点击展开文件明细）。
- SillyTavern 酒馆适配保持 66 个程序文件，程序指纹维持 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`，与 `v1.1.0` 至 `v1.3.6` 存档兼容；随应用提供的官方技能维持 `v0.3.5`。

### 修复

- 修复「扮演偏好」将文风切换为「不启用」并确认后会回跳至旧文风、开局弹窗无预设的自定义文风说明被重置，以及「导入酒馆预设」弹窗默认勾选设为作品默认和切换目标分类时覆盖手动编辑正文的问题。
- 修复普通酒馆角色卡导入命中世界书禁用词、破折号或单行包裹标签时报错中止且错误提示显示为 `[object Object]`，以及导入后作品副标题残留原始尖括号标签的问题。

### 发布产物

- `Yggdrasill-1.3.7-macos-arm64.dmg`
- `Yggdrasill-1.3.7-macos-x64.dmg`
- `Yggdrasill-1.3.7-windows-x64.zip`
- `Yggdrasill-1.3.7-windows-x64-setup.exe`
- `Yggdrasill-1.3.7-windows-arm64.zip`
- `Yggdrasill-1.3.7-windows-arm64-setup.exe`
- `Yggdrasill-1.3.7-linux-x64.tar.gz`
- `Yggdrasill-1.3.7-linux-x64.deb`
- `Yggdrasill-1.3.7-linux-x64.rpm`
- `Yggdrasill-1.3.7-linux-arm64.tar.gz`
- `Yggdrasill-1.3.7-linux-arm64.deb`
- `Yggdrasill-1.3.7-linux-arm64.rpm`
- `Yggdrasill-1.3.7-android-arm64.apk`
- `Yggdrasill-1.3.7-android-x64.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.3.6] - 2026-12-29

### 新增

- 客户端「扮演」存档管理新增重命名和删除操作，并扩展第 0 轮开场白为「预设」「AI 生成」「自定」三种方式：选择「AI 生成」时支持填写开场补充提示，创建存档后直接按当前扮演角色、开局方案、初始时间地点和在场人物生成第 0 轮开场白（不占用第 1 轮玩家输入），第 0 轮开场白标题旁同步提供原位生成和重新生成按钮；删除当前仅有的存档时自动重置为新的默认第 0 轮存档。
- 客户端「AI 助手」已完成回复底部新增「复制回复」快捷按钮，底部「诊断」面板顶栏新增「重新校验」刷新按钮，桌面端原生「编辑」菜单补齐标准剪切、复制、粘贴和全选快捷键动作转发。

### 变更

- 移除客户端内置 API 助手单轮默认 16 步硬编码上限，改为仅在连续 5 步调用完全相同的工具和参数且连续报错时自动熔断停止，并保留本轮已修改文件的改动快照。
- 重组客户端「扮演」顶栏和左侧面板按钮布局，将「新建存档」和仅限第 0 轮可用的「调整开局」拆分为独立入口：桌面扮演窗格顶栏左侧改为可点击的当前存档下拉菜单和「新建存档」按钮，中部状态标签在第 1 轮及以后点击时展开并聚焦左侧「扮演」面板，右侧仅保留「设定变更」和「扮演偏好」，并将「导入聊天记录」归入左侧「工具 → 导入导出」和命令面板；左侧「扮演」面板将「存档」列表移至顶部第 1 节，存档管理弹窗移除原有的底部文本框隐式分叉；移动端第二层上下文栏同步增加可点击的当前存档标签并精简更多菜单。
- 统一整理客户端扮演、写作、工具、世界视图、AI 助手、设置和预设导入界面的操作文案（如「从扮演记录改编」「正在生成…」「重新生成」「连接成功」「AI 整理 / 直接合并」及事件树统计文案），移除桌面扮演生成期间正文末尾重复的状态行和停止按钮，并清理新建作品初始模板中的修饰套话。
- SillyTavern 酒馆适配保持 66 个程序文件，程序指纹维持 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`，与 `v1.1.0` 至 `v1.3.5` 存档兼容；随应用提供的官方技能维持 `v0.3.5`。

### 修复

- 修复外部命令行或文件管理器删除、移走已打开标签页对应的文件后，工作台未及时释放旧内容导致底部「诊断」面板仍保留旧报错的问题；外部程序改写处于表单视图且无未保存修改的标签页时同步刷新表单内容。
- 修复客户端「AI 助手」面板拖选正文时高亮对比度不足、行内代码底色遮挡选区，以及在 macOS 下按 `⌘C` 复制失效或右键菜单将多词选区重置为单个词的问题。
- 修复本地目录作品新建扮演存档、第 0 轮读取开局方案或执行「导入聊天记录」时未实时同步作品目录最新文件的问题；作品未配置 `卡面.yaml` 或所选非默认开局方案未单独配置开场白时，不再串用其他方案开场白或留白，自动回退展示该方案的 `概述` 或 `世界概况` 摘要。

### 发布产物

- `Yggdrasill-1.3.6-macos-arm64.dmg`
- `Yggdrasill-1.3.6-macos-x64.dmg`
- `Yggdrasill-1.3.6-windows-x64.zip`
- `Yggdrasill-1.3.6-windows-x64-setup.exe`
- `Yggdrasill-1.3.6-windows-arm64.zip`
- `Yggdrasill-1.3.6-windows-arm64-setup.exe`
- `Yggdrasill-1.3.6-linux-x64.tar.gz`
- `Yggdrasill-1.3.6-linux-x64.deb`
- `Yggdrasill-1.3.6-linux-x64.rpm`
- `Yggdrasill-1.3.6-linux-arm64.tar.gz`
- `Yggdrasill-1.3.6-linux-arm64.deb`
- `Yggdrasill-1.3.6-linux-arm64.rpm`
- `Yggdrasill-1.3.6-android-arm64.apk`
- `Yggdrasill-1.3.6-android-x64.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.3.5] - 2026-12-29

### 新增

- 桌面客户端新增「打开所在文件夹」和「导入来源资料」：欢迎页作品菜单、顶栏作品切换菜单、「文件」面板工具栏和命令面板可直接在系统文件管理器中定位当前作品目录；「文件」面板工具栏和命令面板支持多选原作参考文件按原始字节拷入作品目录下的 `来源资料/`。「文件」面板同步展示可读写的 `作者资料/` 和只读的 `来源资料/`（超过 `256 KB` 的文本按前段预览），内置 API 模型的 AI 助手与随包 `yggdrasill-mcp` 支持对 `来源资料/` 执行只读目录浏览、检索和分页读取，导出角色卡 `PNG` 或作品 `ZIP` 时 `作者资料/` 和 `来源资料/` 均不纳入产物。
- 世界书检查新增非阻断创作提示：`ygg check`, `ygg status`, MCP `ygg_check` / `ygg_status` 以及客户端底部状态栏和「工具 → 检查」面板统一提示 `扮演准则/` 内混写角色设定或开局画面、装备条目写死持有者、`角色印象.txt` 在核心身份写入可易主持有物或在表现禁区写入一次性开局限制，以及 `基本信息.txt` 在姓名、种族、出身中借括号附加别名、体貌、伪装状态或防剧透说明等问题。
- 在线文档站「入门指南」首篇新增 `docs/软件介绍.md`，刷新默认「素白」主题工作台和《三国演义》空间地图亮暗实机截图，在《创作指南》《快速上手》《规范与扮演》补充各系统应用数据目录和扮演存档保存位置说明，并为仓库首页顶图与导航卡片 `SVG` 增加移动端窄屏自适应布局。

### 变更

- 更新客户端 AI 助手常驻引导、MCP `yggdrasill://guide`、`docs/写作规范.md` 以及随应用提供的官方技能（`v0.3.4` 升至 `v0.3.5`）：明确具名主角须作为标准角色组建入 `世界书/角色/`（保留字 `玩家` 仅用于无预设身份的自建槽位）、`扮演准则/` 仅放全局文风和通用叙事纪律、第一幕开场白和默认扮演角色组归入作品根目录 `卡面.yaml`，并移除角色基本信息中诱导使用括号附加说明的表述。
- 客户端「扮演」新建存档弹窗在作品包含可选角色组时默认选中「扮演角色」，并按 `卡面.yaml` 的 `默认扮演角色组`、旧存档同名已转正角色组、`主角` 分类角色组的顺序自动预选角色。
- SillyTavern 酒馆适配保持 66 个程序文件，程序指纹维持 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`，与 `v1.1.0` 至 `v1.3.4` 存档兼容。

### 修复

- 修复作品未配置 `卡面.yaml` 或未声明 `开场命令` 时新建扮演存档第 0 轮当前地点留空的问题；现自动按所选开局方案的 `开局地点`（未填写时回退至所选扮演角色组的 `初始所在`）写入初始场景，并将同处一地且默认启用的其他角色标记为在场。
- 修复桌面客户端从系统图标或启动器打开时，底部内置终端未加载用户登录环境和常见工具路径，导致执行 `ygg`, `brew` 等命令提示找不到可执行文件或出现 `zsh` 补全初始化告警的问题。

### 发布产物

- `Yggdrasill-1.3.5-macos-arm64.dmg`
- `Yggdrasill-1.3.5-macos-x64.dmg`
- `Yggdrasill-1.3.5-windows-x64.zip`
- `Yggdrasill-1.3.5-windows-x64-setup.exe`
- `Yggdrasill-1.3.5-windows-arm64.zip`
- `Yggdrasill-1.3.5-windows-arm64-setup.exe`
- `Yggdrasill-1.3.5-linux-x64.tar.gz`
- `Yggdrasill-1.3.5-linux-x64.deb`
- `Yggdrasill-1.3.5-linux-x64.rpm`
- `Yggdrasill-1.3.5-linux-arm64.tar.gz`
- `Yggdrasill-1.3.5-linux-arm64.deb`
- `Yggdrasill-1.3.5-linux-arm64.rpm`
- `Yggdrasill-1.3.5-android-arm64.apk`
- `Yggdrasill-1.3.5-android-x64.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.3.4] - 2026-12-28

### 新增

- 设置页「云端同步」卡片新增实时同步进度条与「取消同步」按钮：同步期间按阶段展示当前作品名称和文件完成进度，点击取消后立即中断传输并释放云端同步锁。

### 变更

- Android 客户端安装包对齐桌面端拆分为独立单架构构建：分别提供面向主流真机的 `Yggdrasill-1.3.4-android-arm64.apk`（`arm64-v8a`，安装包体积缩减约一半）与面向桌面模拟器的 `Yggdrasill-1.3.4-android-x64.apk`（`x86_64`），正式发布产物扩充至 17 项。
- WebDAV 同步改为按目录层级并发创建目录，并以 6 路有界并发执行文件上传、下载和中断恢复，每完成 64 项变更增量提交一次远端清单，同时补充连接保活、传输断连自动重试与长耗时云端锁自动续租。
- SillyTavern 酒馆适配保持 66 个程序文件，程序指纹维持 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`，与 `v1.1.0` 至 `v1.3.3` 存档兼容；随应用提供的官方技能维持 `v0.3.4`。

### 修复

- 修复首次向空 WebDAV 目录同步时将未改动的内置《三国演义》示例作品全量逐文件上传导致耗时过长的问题，并自动清理旧版首次上传中断残留的待处理清单；内置示例在产生编辑、推进扮演轮次或主动删除时仍按既有规则同步作品或删除标记。

### 发布产物

- `Yggdrasill-1.3.4-macos-arm64.dmg`
- `Yggdrasill-1.3.4-macos-x64.dmg`
- `Yggdrasill-1.3.4-windows-x64.zip`
- `Yggdrasill-1.3.4-windows-x64-setup.exe`
- `Yggdrasill-1.3.4-windows-arm64.zip`
- `Yggdrasill-1.3.4-windows-arm64-setup.exe`
- `Yggdrasill-1.3.4-linux-x64.tar.gz`
- `Yggdrasill-1.3.4-linux-x64.deb`
- `Yggdrasill-1.3.4-linux-x64.rpm`
- `Yggdrasill-1.3.4-linux-arm64.tar.gz`
- `Yggdrasill-1.3.4-linux-arm64.deb`
- `Yggdrasill-1.3.4-linux-arm64.rpm`
- `Yggdrasill-1.3.4-android-arm64.apk`
- `Yggdrasill-1.3.4-android-x64.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.3.3] - 2026-12-28

### 新增

- 桌面客户端扩展为全系统双架构（`x64` 和 `arm64`）原生安装包矩阵：新增 macOS Intel（`Yggdrasill-1.3.3-macos-x64.dmg`）、Windows ARM64（`Yggdrasill-1.3.3-windows-arm64.zip`, `Yggdrasill-1.3.3-windows-arm64-setup.exe`）以及 Linux ARM64（`Yggdrasill-1.3.3-linux-arm64.tar.gz`, `Yggdrasill-1.3.3-linux-arm64.deb`, `Yggdrasill-1.3.3-linux-arm64.rpm`）正式构建产物，与既有 macOS Apple Silicon, Windows x64, Linux x64 和 Android 64 位双架构安装包并列发布。
- 桌面随包 MCP 辅助程序 `yggdrasill-mcp` 新增 `--client-assistant` 客户端助手挂载模式，仅屏蔽互动扮演技能和扮演回合会话工具，不影响外部独立挂载 `ygg mcp` 或 `yggdrasill-mcp` 时的完整工具集。

### 变更

- 收敛客户端「AI 助手」与工作台「扮演」模块的职责分工：客户端内的 AI 助手（含内置 API 模型、挂载随包 MCP 的本机 CLI Agent、技能管理面板与快捷起步）屏蔽 `ygg-play` 和扮演回合操作，专注世界书构筑、空间地图绘制、创作规范预设和写作共创；互动扮演统一在工作台「扮演」模块进行。
- 随应用提供的官方技能从 `v0.3.3` 更新至 `v0.3.4`，同步 `ygg-play` 和 `ygg-guide` 的宿主分工说明以及 `ygg norms import-st` 用法文档。
- 收敛在线文档站和入门文档结构：`docs/快速上手.md` 聚焦客户端三步上手，纯命令行、外部技能安装和 MCP 服务配置拆分至独立文档 `docs/外部接入.md`；文档站补充石板蓝引用链接色、站内与站外链接标识、当前页侧栏定位、面包屑、上下篇导览卡以及架构沙盘工序目录联动。
- SillyTavern 酒馆适配保持 66 个程序文件，程序指纹维持 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`，与 `v1.1.0` 至 `v1.3.2` 存档兼容。

### 修复

- 修复桌面端在「扮演」和「写作」等单轮生成场景选用本机 Codex CLI Agent 时，因启动初期异步模型列表尚未返回导致所选子模型和思考强度未随请求生效的问题。

### 发布产物

- `Yggdrasill-1.3.3-macos-arm64.dmg`
- `Yggdrasill-1.3.3-macos-x64.dmg`
- `Yggdrasill-1.3.3-windows-x64.zip`
- `Yggdrasill-1.3.3-windows-x64-setup.exe`
- `Yggdrasill-1.3.3-windows-arm64.zip`
- `Yggdrasill-1.3.3-windows-arm64-setup.exe`
- `Yggdrasill-1.3.3-linux-x64.tar.gz`
- `Yggdrasill-1.3.3-linux-x64.deb`
- `Yggdrasill-1.3.3-linux-x64.rpm`
- `Yggdrasill-1.3.3-linux-arm64.tar.gz`
- `Yggdrasill-1.3.3-linux-arm64.deb`
- `Yggdrasill-1.3.3-linux-arm64.rpm`
- `Yggdrasill-1.3.3-android.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.3.2] - 2026-12-27

### 新增

- 桌面端 AI 助手新增本机 CLI Agent 内联交互提问卡片：支持单选（含「其他」自定义输入）、多选（最小和最大项数校验）、是与否切换、文本、整数、小数和密码遮罩输入，提交或跳过后收起为紧凑摘要，密码字段回答不写入会话记录。

### 修复

- 修复桌面端使用本机 CLI Agent 时，CLI 发出的交互提问表单和多项选择请求被混入工具执行审批的问题：将 ACP `elicitation/create`、携带多个互斥批准项或问题列表的 `session/request_permission`，以及 Codex `item/tool/requestUserInput` 和 `mcpServer/elicitation/request` 拆分为独立的用户提问通道，在「自动允许」和「只读」权限档位下均会暂停等待用户作答并在等待期间暂停轮次超时计时，常规单次工具执行审批保持原有行为；无聊天面板的后台单轮生成遇到提问请求时自动跳过，避免后台调用挂起。

### 变更

- SillyTavern 酒馆适配保持 66 个程序文件，程序指纹维持 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`，与 `v1.1.0` 至 `v1.3.1` 存档兼容。

### 发布产物

- `Yggdrasill-1.3.2-macos-arm64.dmg`
- `Yggdrasill-1.3.2-windows-x64.zip`
- `Yggdrasill-1.3.2-windows-x64-setup.exe`
- `Yggdrasill-1.3.2-linux-x64.tar.gz`
- `Yggdrasill-1.3.2-linux-x64.deb`
- `Yggdrasill-1.3.2-linux-x64.rpm`
- `Yggdrasill-1.3.2-android.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.3.1] - 2026-12-26

### 变更

- 优化桌面工作台「地图」视图的 SVG 底图和点阵渲染性能：解析阶段预编译 CSS 选择器和节点类名集合并按需缓存几何路径，按 SVG 内容哈希、亮暗主题色板和字体在 `viewBox` 坐标系录制有界 LRU 矢量 `Picture` 缓存，缩放和调整底图透明度时直接复用矢量绘制指令而不再逐帧重复解析路径字符串；「素白」`16 px` 和「暖纸」`48 px` 点阵底纹改为批量点集绘制，将静态底图层与动态通道交互层拆分为各自独立的重绘边界，并对当前层节点、人物和事件聚合结果以及同层通道和出口锚点按输入键缓存，减少鼠标悬停、点选、拖拽和连续缩放时的重复计算和底图重绘。
- SillyTavern 酒馆适配保持 66 个程序文件，程序指纹维持 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`，与 `v1.1.0` 至 `v1.3.0` 存档兼容。

### 修复

- 修复导入含 `{{user}}` 或 `{{char}}` 等宏占位符的 SillyTavern 预设并启用后，在「扮演」模式发送行动时因扮演偏好文本被送入引擎协议模板展开而报 `未知模板占位符` 的问题；现已将引擎协议模板占位符展开与作品创作规范、存档扮演偏好字面文本分离，已有保存的预设无需重新导入即可正常使用。
- SillyTavern 预设导入在「离线合并」和「AI 整理」生成创作规范预设时，自动将条目和草稿中残留的 `{{user}}` / `<USER>` 转换为「玩家」、`{{char}}` / `<BOT>` 转换为「角色」（第 1 步条目预览仍保留原始宏文本和「含宏」提示），补充预设名称 60 字符截断后的首尾点清洗，并修复客户端切换到「离线合并」时预填未清洗源文件名导致部分文件名预览报错的问题。
- 修复「扮演」页面发送行动时若在上下文组装阶段报错或模型未返回正文即出错，输入框内已填写的行动草稿被清空的问题。

### 发布产物

- `Yggdrasill-1.3.1-macos-arm64.dmg`
- `Yggdrasill-1.3.1-windows-x64.zip`
- `Yggdrasill-1.3.1-windows-x64-setup.exe`
- `Yggdrasill-1.3.1-linux-x64.tar.gz`
- `Yggdrasill-1.3.1-linux-x64.deb`
- `Yggdrasill-1.3.1-linux-x64.rpm`
- `Yggdrasill-1.3.1-android.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.3.0] - 2026-12-26

### 新增

- 桌面端客户端（macOS, Linux, Windows）接入本机 CLI Agent 双协议运行时（支持标准 ACP 协议和 Codex `app-server` 协议），内置 13 项常见 CLI 工具自动检测和自定义命令配置，支持连接测试、模型列表和思考档位缓存以及三态代理设置。主力模型和独立后台模型可分别选用 API 接口或本机 CLI，右侧 AI 助手及扮演叙事、扮演后台状态更新、写作续写、扮演转章、防吃书深度校对、写作同步设定、SillyTavern 预设整理均支持调用本机 CLI。本机 CLI 配置独立保存在当前设备，不参与 WebDAV 跨端设置覆盖。
- 开放世界树 MCP 服务：命令行工具新增第 17 个顶层子命令 `ygg mcp`，桌面客户端安装包内置 `yggdrasill-mcp` 辅助程序（暴露 24 项只读工具、17 项写入工具和 3 项只读资源，覆盖创作指南、作品指令和技能目录，支持 `--read-only` 只读隔离和延迟目录绑定）。桌面端 AI 助手启动本机 CLI 时自动挂载随包 MCP 服务并结合目录快照提供改动查看和恢复，也支持「每次询问」档位下的内联权限确认；设置页新增外部 MCP 配置预览和「复制 MCP 配置」操作。
- AI 助手新增作品级多会话保存和管理（保存在应用数据目录，不写入作品文件夹），顶栏提供「新建会话」和「历史会话」入口，支持按标题和对话正文搜索、按后端筛选、行内重命名、运行中会话禁删保护、清理已结束会话时同步清理关联改动记录，以及 API 和本机 CLI 双后端续聊。
- AI 助手对话区（含可折叠思考块）和扮演正文新增原生轻量 Markdown 渲染：AI 助手支持标题、粗斜体、删除线、行内代码、带复制按钮的围栏代码块、列表、引用、表格、分隔线和作品内相对文件路径点击打开；扮演正文支持粗斜体、引用和场景分隔线。

### 变更

- 在线交互式文档站的命令行索引同步更新为 17 项顶层子命令，新增 `ygg mcp` 参数和配置参考。
- SillyTavern 酒馆适配保持 66 个程序文件，程序指纹维持 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`，与 `v1.1.0` 至 `v1.2.2` 存档兼容。

### 修复

- 重构 AI 助手对话面板、扮演阅读区及历史会话等配套弹层的滚动控制器绑定，移除消息流内嵌套的独立纵向滚动文本控件，改为单层选择区和显式单一滚动条绑定，修复桌面端鼠标悬停正文时滚轮事件被截留以及输出过程中向上滚动阅读被强行拉回底部的问题。

### 发布产物

- `Yggdrasill-1.3.0-macos-arm64.dmg`
- `Yggdrasill-1.3.0-windows-x64.zip`
- `Yggdrasill-1.3.0-windows-x64-setup.exe`
- `Yggdrasill-1.3.0-linux-x64.tar.gz`
- `Yggdrasill-1.3.0-linux-x64.deb`
- `Yggdrasill-1.3.0-linux-x64.rpm`
- `Yggdrasill-1.3.0-android.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.2.2] - 2026-12-26

### 新增

- 客户端新增「素白」默认主题预设，并保留原有「暖纸」主题预设。在「设置」的「阅读」分区中，可通过「主题风格」切换「素白」或「暖纸」，并与「外观模式」的亮色、暗色或跟随系统组合使用，主题风格偏好可随 WebDAV 设置同步。「素白」预设采用单平面细线布局，亮色底面为 `#FAFAF8`，暗色底面为 `#0D1117`，桌面欢迎页顶部展示像素粒子世界树题头和横线作品名录，多窗格标签采用底边下划线样式，地图画布切换为 `16 px` 点阵底纹。
- 上线离线自包含的交互式文档站（https://groundgrounder.github.io/Yggdrasill/），按快速上手、世界书构筑、引擎机制和参考字典重构四层文档结构，补充《创作指南》和《规范与扮演》，在核心文档中嵌入亮暗双主题矢量机制图谱，并提供全文搜索、架构视图以及 16 个命令和 16 项技能的索引名录。
- 启动应用时，若检测到内置示例《三国演义》为未修改的旧版内容，客户端会自动更新至当前随包版本（含东汉九州空间地图）；若用户已在示例中推进扮演或修改过内容，客户端会保留现有数据不自动覆盖。当作品列表中不存在内置示例时，桌面欢迎页和移动端书架会显示「装入《三国演义》」按钮，内置示例菜单新增带确认提示的「重置示例作品」操作。

### 变更

- macOS, Windows, Linux 和 Android 四端系统启动图标统一更新为 `14×14` 像素矩阵世界树造型，与「素白」和暗色色板一致。macOS 支持 macOS 26 及更高版本的多图层图标和外观切换，Linux 安装包和 Nix 构建改为使用独立的满幅圆角方板图标，Android 新增 API 26 及更高版本的自适应图标和单色图标。
- 校正客户端界面的本地「导入」和「导出」线性图标方向，「导入」统一为箭头落入本地托盘，「导出」统一为箭头离开本地托盘。
- SillyTavern 酒馆适配保持 66 个程序文件，程序指纹维持 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`，与 `v1.1.0`, `v1.2.0` 和 `v1.2.1` 存档兼容。

### 修复

- 修复客户端写作模块的 8 项写入操作在返回作品状态时遗漏应用级全局创作规范预设的问题；修复内置 AI 助手执行写作「同步设定」写入世界书时未迁移重命名或移动文件（`movedFiles`）的问题。
- WebDAV 同步要求非本地回环地址必须使用 `https://` 连接，并将强制解锁改为显式调用参数；将 WebDAV 文件密钥派生和内置 AI 助手文件对比计算移至后台线程，为内置脚本引擎补充执行超时中断，缩短终端读写锁持有时间，并修复分屏窗格关闭文件标签后的滚动控制器释放和 macOS 窗口交通灯按钮重复布局问题。

### 发布产物

- `Yggdrasill-1.2.2-macos-arm64.dmg`
- `Yggdrasill-1.2.2-windows-x64.zip`
- `Yggdrasill-1.2.2-windows-x64-setup.exe`
- `Yggdrasill-1.2.2-linux-x64.tar.gz`
- `Yggdrasill-1.2.2-linux-x64.deb`
- `Yggdrasill-1.2.2-linux-x64.rpm`
- `Yggdrasill-1.2.2-android.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.2.1] - 2026-12-24

### 修复

- 扮演中动态事件的关键词自动剔除角色名、别名、世界书装备名，以及玩家自定义装备和技能名，避免旧事件被常驻角色或随身器物反复带入上下文；旧事件仅在助手前文出现关键词时不再无上限挤占近期经历，玩家主动提及仍可立即召回。
- 扮演中的动态伏笔在玩家离开相关地点后自动静默，连续多次未获回应的伏笔进入休眠，仅在玩家点名、回到关联地点或临近预计日期时恢复提示；收敛长名称伏笔的切词范围，且异地正文偶合不再误增忽略计数。
- 命令行 `ygg play stage` 省略玩家输入时返回友好提醒，避免静默遗漏玩家发言；自建玩家模式下状态同步提示词明确标注玩家变更路径，同时精炼事件摘要、体貌更新和知识条目规范。

### 变更

- 随应用提供的官方技能从 `v0.3.1` 更新至 `v0.3.3`（仍为 16 项技能），补齐 `ygg-play` 的暂存输入参数、状态同步精炼规则、长局意象轮换和初始建档要点。
- 发布流水线的 macOS 桌面构建节点对齐为 `macos-latest`；SillyTavern 酒馆适配保持 66 个程序文件，程序指纹维持 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`，与 `v1.1.0` 和 `v1.2.0` 存档兼容。

### 发布产物

- `Yggdrasill-1.2.1-macos-arm64.dmg`
- `Yggdrasill-1.2.1-windows-x64.zip`
- `Yggdrasill-1.2.1-windows-x64-setup.exe`
- `Yggdrasill-1.2.1-linux-x64.tar.gz`
- `Yggdrasill-1.2.1-linux-x64.deb`
- `Yggdrasill-1.2.1-linux-x64.rpm`
- `Yggdrasill-1.2.1-android.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.2.0] - 2026-12-23

### 新增

- 纯文本创作规范多预设池：作品根目录下新增平级的 `规范/` 目录（含共用默认配置 `规范/配置.yaml` 与 `文本规范/`，`文风/`，`旁白/` 三类 Markdown 预设），内置 9 套只读基线预设（1 套文本规范「内置默认」、6 套文风预设和 2 套旁白预设），并支持应用级全局复用预设。建立「作品默认 → 扮演存档或写作书目与故事线按需覆写」的三级继承机制。
- 命令行新增顶层子命令 `ygg norms`，顶层子命令总数增至 16 个。`ygg norms` 提供 `list`，`show`，`save`，`delete`，`use` 和 `import-st` 6 个操作，用于管理预设池、更新作品默认配置以及导入 SillyTavern 预设。`ygg play config` 扩展支持创作规范、文风和旁白角色参数，`ygg novel` 新增第 12 个子动作 `config`，用于设置书目和故事线的规范与文风绑定。
- 扮演顶栏新增统一的「扮演偏好」面板，开局窗口新增折叠偏好区，集中管理文本规范、文风与人称篇幅、旁白角色、动态新增设定和结尾行动选项开关。开启行动选项后，界面可将正文末尾的编号行动选项剥离为可点击按钮。
- 写作页的书目设置与故事线设置新增文本规范和文风预设选择器，并与扮演侧共用纯文本「管理预设」弹窗，支持浏览和复制内置底稿、新建、编辑、删除预设，以及切换当前作品默认配置。
- 「管理预设」弹窗新增「导入酒馆预设」，支持读取最高 16 MB 的 SillyTavern 预设 JSON 文件，自动剥离 `extensions` 扩展（保留正则脚本数与体积统计）、优先按 `character_id=100001` 解析提示词顺序、解包嵌套宏变量并去重引用、分类折叠噪声与未启用可选条目，并提供采样参数只读参考。提供「AI 智能整理」（调用主力模型拆分提纯为可编辑的文本规范、文风和按需启用的旁白草稿及丢弃说明，可逐张选择保存范围并设为作品默认）和「离线直接合并」两种模式。
- 内置 AI 助手新增 8 项创作规范与偏好工具（`ygg_norms_list`，`ygg_norms_show`，`ygg_norms_save`，`ygg_norms_delete`，`ygg_norms_use`，`ygg_norms_parse_st_preset`，`ygg_play_config` 和 `ygg_novel_config`），可在当前作品内协助解析酒馆预设、共创规范文件并调整绑定（不修改全局预设目录）。
- WebDAV 同步新增覆盖作品级 `规范/` 目录与应用级全局预设目录；角色卡导出不纳入 `规范/`。

### 变更

- 随应用提供的官方技能从 `v0.3.0` 更新至 `v0.3.1`（仍为 16 项技能），升级 `ygg-play` 和 `ygg-novel` 以支持创作规范多预设池、偏好开关及对话共创保存流程。
- SillyTavern 酒馆适配保持 66 个程序文件，程序指纹维持 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`，与 `v1.1.0` 存档完全兼容。

### 修复

- 更正写作参考文档中遗留的酒馆适配文件数说明（由 64 个文件更正为 66 个文件）。

### 发布产物

- `Yggdrasill-1.2.0-macos-arm64.dmg`
- `Yggdrasill-1.2.0-windows-x64.zip`
- `Yggdrasill-1.2.0-windows-x64-setup.exe`
- `Yggdrasill-1.2.0-linux-x64.tar.gz`
- `Yggdrasill-1.2.0-linux-x64.deb`
- `Yggdrasill-1.2.0-linux-x64.rpm`
- `Yggdrasill-1.2.0-android.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.1.0] - 2026-12-23

### 新增

- 世界书可用 `设定/空间.yaml` 声明空间规则，并为地点指定三维坐标、独立空间、通道和底图。检查器会检查空间声明，并提示与行程耗时冲突的事件。具备空间数据的世界书可在单轮上下文中加入以当前地点为中心的地图切片，列出附近地点的距离、方位和行程耗时。未配置空间数据的世界书继续输出原有上下文。
- 命令行新增 `ygg map`，顶层子命令总数增至 15 个。`ygg map` 提供 `tree`，`distance`，`slice`，`canvas` 和 `validate-svg` 5 个操作，可查看地点树、查询两地距离和耗时、提取指定地点的空间切片、导出底图的绘制坐标并检查 SVG 文件。
- 桌面工作台的第 6 个世界视图「地图」可逐层进入地点、切换楼层，并显示自动比例尺和指北针。「按时间」可筛选该时点的角色和事件。地点按三档呈现，标签自动避让。选中地点时，地图会突出相关通道。编辑模式支持拖动地点和修改三维坐标。写作页和扮演页均可跳转到对应地点。
- 作品的 `地图/` 目录可保存静态 SVG 和位图底图。桌面端支持离线渲染，可按两点或比例尺校准底图。WebDAV 同步包括 `地图/`。
- 内置 AI 助手提供 5 项地图工具，可读取地点树、测距、提取空间切片、获取绘制坐标和保存 SVG 底图。《三国演义·第一至三回》示例采用东汉九州空间设定，包含 65 个地点和 5 张按地理类别着色的 SVG 底图。
- 桌面端可导入和管理自定义技能。「允许编辑内置技能」默认关闭，开启后可保存对内置技能的本地修改，关闭后恢复使用官方内容。
- 内置 AI 助手可读取应用级和作品级两份 `AGENTS.md`。WebDAV 可同步应用级指令、自定义技能、内置技能的本地修改和作品级指令。角色卡导出不纳入 `地图/` 和 `AGENTS.md`。

### 变更

- 随应用提供的官方技能从 `v0.2.1` 的 15 项更新至 `v0.3.0` 的 16 项，新增可选的「空间地图」技能（`ygg-map`），并精简原有 15 项技能的说明。外部 Agent 可按官方技能仓的 `INSTALL.md` 安装技能和 `ygg` 命令行工具。
- 扮演中未被触及的动态伏笔会在后续轮次降低提示频率。正文由在场人物的行动和叙事场景收束，省去主持式线索总结和行动选项。
- 「设置」中的「叙事温度」和「最大输出长度」移至「主力模型」卡片底部。
- 命令行统一写作和扮演的术语。桌面阅读预览会隐藏 Markdown 源文里的 HTML 作者注释。
- SillyTavern 酒馆适配从 64 个程序文件增至 66 个，程序指纹为 `de5d34d72bea7c7460639f54bc764613c60c75e73bea887d55bdf7550a9cd9fd`。在作品文件夹重新打包时，兼容 `v1.0.2` 和 `v1.0.3` 存档可运行 `ygg pack --compatible 0d5e8b0141fccb1934a3d0e837038949a417ac96129775236efb40a2179e905b`。兼容 `v1.0.0` 和 `v1.0.1` 时，可另加 `--compatible 17af913a480d75ecccb7d0079c64878a8dcc770f51ba629ed4c525a3879a15a5`。

### 修复

- 内置 AI 助手开启深度思考或生成较长的 SVG 底图时，分别检查原始响应、解码内容和接收缓冲区的大小上限，并合并相邻且同类的思考文本片段。
- 修复内置 AI 助手绘制底图时拒绝可省略的空参数，以及部分思考文本无法显示的问题。
- 大量地点未配置坐标时，地图将这些地点排列在底图下方的网格内，避免挤压底图或相互重叠。
- 地图的时间筛选移到顶栏，滑块仅在选择「按时间」后显示，避免遮挡比例尺。

### 发布产物

- `Yggdrasill-1.1.0-macos-arm64.dmg`
- `Yggdrasill-1.1.0-windows-x64.zip`
- `Yggdrasill-1.1.0-windows-x64-setup.exe`
- `Yggdrasill-1.1.0-linux-x64.tar.gz`
- `Yggdrasill-1.1.0-linux-x64.deb`
- `Yggdrasill-1.1.0-linux-x64.rpm`
- `Yggdrasill-1.1.0-android.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.0.3] - 2026-12-12

### 修复

- 写作时使用「同步设定」，客户端会在提示词中优先列出本章提及的所有既有角色、条目和事件的标识，并列明允许修改的字段。提交前，引擎会跳过重复提议的已有条目，保留原文。个别状态变化不符合规则时，引擎会逐条过滤并说明原因，其余有效提议仍可确认。客户端按括号配对提取结果，遇到输出截断或解析失败时最多自动重试 2 次。
- 「防吃书」中的「AI 深度校对」也会按括号配对提取结果，遇到输出截断或解析失败时最多自动重试 2 次。若重试后仍无法解析，界面会用中文说明原因，不再显示底层格式错误。若输出被截断，界面会提示在「设置」中留空或调大「最大输出长度」。
- 使用「从本章扮演」时，留空存档名称会自动生成「扮演 · 章节标题」。默认开场说明和错误提示也统一使用「扮演」。
- 新建空白作品、导入世界包、回退轮次或丢弃设定变更后，客户端同步世界书时会补齐「角色」「历史」「设定」三个固定目录，并清理删除文件后留下的空子目录。使用命令行检查世界书时，不再因这些目录缺失或残留而报错。

### 变更

- 「设置」中，主力模型和独立后台模型的「最大输出长度」默认留空，由模型按默认上限生成正文。只有为主力模型填写正整数时，客户端才会向模型接口传入该上限。已有配置仍可使用。
- macOS 依赖锁定文件更新了原生核心的校验和。
- 酒馆适配仍使用 64 个程序文件，程序指纹保持为 `0d5e8b0141fccb1934a3d0e837038949a417ac96129775236efb40a2179e905b`，与 `v1.0.2` 的存档完全兼容。

### 发布产物

- `Yggdrasill-1.0.3-macos-arm64.dmg`
- `Yggdrasill-1.0.3-windows-x64.zip`
- `Yggdrasill-1.0.3-windows-x64-setup.exe`
- `Yggdrasill-1.0.3-linux-x64.tar.gz`
- `Yggdrasill-1.0.3-linux-x64.deb`
- `Yggdrasill-1.0.3-linux-x64.rpm`
- `Yggdrasill-1.0.3-android.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.0.2] - 2026-12-12

### 修复

- 新建空白作品时，填写合法的主角名会自动创建对应的角色组，并以扮演模式开局。留空时以匿名模式开局。后台状态同步取消对保留词「玩家」的特殊处理，统一按已启用的角色组识别参与者。早期存档仍可读取。
- 扮演中新增角色和地点须符合中文命名规则。提交前，引擎会剔除未声明的字段、跳过重复条目，并填入省略字段的默认值。客户端后台状态同步失败时可自动重试最多 3 次，每次附上纠错说明。
- 桌面端上下文预览可查看全部地点、在场角色组和命中项。输入关键词可即时筛选，已选角色会置顶，命中项较多时可展开或收起明细。

### 变更

- 后台状态同步按世界书启用的能力提供规则和输出结构。装备统一使用「状态/位置」格式，单回合新增角色只需填写 8 个可观测字段。客户端在提示词 JSON 模式下使用紧凑的输出指南，缩短单轮请求。结构化输出模式继续使用完整结构定义。
- 引擎缓存世界书编译结果，缩短大型世界书连续操作的耗时。同步状态前，引擎在内存中剥离模型思考块和辅助标签，保存的原文完整保留。Rust 存储层移除了无法触发的状态确认失效分支。
- 酒馆适配使用 64 个程序文件，程序指纹更新为 `0d5e8b0141fccb1934a3d0e837038949a417ac96129775236efb40a2179e905b`，延续对既有存档的兼容。在作品目录重新打包角色卡时，运行 `ygg pack --compatible 17af913a480d75ecccb7d0079c64878a8dcc770f51ba629ed4c525a3879a15a5` 可加入 `v1.0.0` 和 `v1.0.1` 共用的程序指纹。

### 发布产物

- `Yggdrasill-1.0.2-macos-arm64.dmg`
- `Yggdrasill-1.0.2-windows-x64.zip`
- `Yggdrasill-1.0.2-windows-x64-setup.exe`
- `Yggdrasill-1.0.2-linux-x64.tar.gz`
- `Yggdrasill-1.0.2-linux-x64.deb`
- `Yggdrasill-1.0.2-linux-x64.rpm`
- `Yggdrasill-1.0.2-android.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.0.1] - 2026-12-11

### 新增

- Linux x86_64 桌面端随 `.tar.gz` 压缩包发布官方 `.deb` 和 `.rpm` 安装包。安装包将客户端装入 `/opt/yggdrasill/`，提供 `/usr/bin/yggdrasill` 启动脚本、桌面快捷方式和多尺寸图标。Linux 发布包在 `ubuntu-22.04`（glibc 2.35）上构建，兼容 Ubuntu 22.04 及以上版本、Debian 12 及以上版本和 RHEL 9 及以上版本，也支持 Fedora 和 openSUSE。

### 修复

- 在 Android 和 iOS 上进入作品后，扮演页与写作页的顶栏统一为左侧返回、居中的「扮演 | 写作」切换胶囊和右侧精简操作入口。下方对称的第二层提供紧凑的上下文信息和快捷操作，让窄屏上的模式切换与功能按钮各有空间。

### 变更

- 统一规范正文和对外文档中的术语，更新 Linux 桌面工作台的亮色及暗色实机截图。
- 酒馆适配仍使用原有的 64 个程序文件，指纹为 `17af913a480d75ecccb7d0079c64878a8dcc770f51ba629ed4c525a3879a15a5`，继续兼容 `v0.1.1` 至 `v1.0.0` 的全部历史存档。

### 发布产物

- `Yggdrasill-1.0.1-macos-arm64.dmg`
- `Yggdrasill-1.0.1-windows-x64.zip`
- `Yggdrasill-1.0.1-windows-x64-setup.exe`
- `Yggdrasill-1.0.1-linux-x64.tar.gz`
- `Yggdrasill-1.0.1-linux-x64.deb`
- `Yggdrasill-1.0.1-linux-x64.rpm`
- `Yggdrasill-1.0.1-android.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [1.0.0] - 2026-12-11

### 新增

- Yggdrasill 提供 macOS, Linux, Windows, Android 和 iOS 原生客户端，采用暖纸亮色和深炭暗色两套无边框平面书页主题。桌面端使用一体式顶栏和单层底部面板，可像 VS Code 一样拆分窗格、拖动标签，并打开事件树、关系图、角色档案、分支推演和上下文预览 5 个世界视图。
- 共享引擎、`ygg novel`、客户端和官方技能均支持写作，扮演在这四层保有对应入口。作品按标准 `小说/` 格式保存书稿，可导出 Markdown, TXT 或 EPUB 3。从章节可进入扮演，也可从扮演记录改编章节。在扮演开局中，选择开局方案后可扮演现有角色或新建角色。
- 内置 AI 助手离线随包提供 `yggdrasill-skills v0.2.1` 的全部 15 项技能。助手优先使用模型原生工具调用，并在需要时改用结构化文本调用。每轮改动可逐项查看，也可恢复整轮改动前的文件。
- WebDAV 同步对设置和 API Key 强制使用端到端加密，对作品内容可单独开启加密。应用通过 PBKDF2 派生密钥，并使用 AES-256-GCM 加密。应用内作品按改动增量双向同步，遇到冲突时保留副本。桌面本地目录可上传 ZIP 快照备份，也可转为同步作品。云端快照可恢复为新作品。
- 初次打开客户端时，三步引导依次介绍工作台、配置模型和开始创作。可跳过模型配置，也可打开内置示例熟悉界面。
- Linux 客户端可通过 Nix Flake 在 NixOS 的隔离环境中构建，并用 `nix run github:groundgrounder/Yggdrasill` 启动，或用 `nix profile add github:groundgrounder/Yggdrasill` 安装。

### 变更

- Yggdrasill 以「创造故事，创造世界」为定位，在同一 AI 工作台内提供写作和扮演。SillyTavern 适配保留为可选扩展。64 个程序文件的指纹更新为 `17af913a480d75ecccb7d0079c64878a8dcc770f51ba629ed4c525a3879a15a5`，延续对 `v0.1.1` 至 `v0.8.1` 历史存档的 100% 向后兼容。重新打包时，可用 `ygg pack --compatible` 加入旧卡的程序指纹（`v0.8.1` 为 `e429981c0e152c4f07d66e99260f04bc05d73161baa85e028deea40271414b5a`）。
- 模型设置提供常用服务商下拉预设，修改后自动保存。扮演和 AI 助手的输入区可切换模型和思考档位。
- 应用内相同语义的操作统一使用同一图标。macOS, Linux, Windows 和 Android 的系统启动图标采用 `M2-C` 书页设计。

### 版本迁移

- 0.x 的 Tauri Studio（`app/`）、`studio-ui/`、`ygg view`（`view/`）和原 GitHub Pages 网页版退役。历史源码和安装包可在 `v0.8.x` 标签及对应的 Releases 中查阅，后续创作可在新客户端中打开现有作品。
- 原主仓 `skills/` 已迁至 [groundgrounder/yggdrasill-skills](https://github.com/groundgrounder/yggdrasill-skills)。外部 Agent 可通过 `npx skills add groundgrounder/yggdrasill-skills` 安装官方技能。

### 发布产物

- `Yggdrasill-1.0.0-macos-arm64.dmg`
- `Yggdrasill-1.0.0-windows-x64.zip`
- `Yggdrasill-1.0.0-windows-x64-setup.exe`
- `Yggdrasill-1.0.0-linux-x64.tar.gz`
- `Yggdrasill-1.0.0-android.apk`
- `sanguo-yanyi-ch01-03.json`
- `yggdrasill.json`
- `SHA256SUMS.txt`

## [0.8.1] - 2026-12-05

`v0.8.1` 为 `v0.8.0` 卡内自进化（续章导出）实机维护版本，修复在真实 SillyTavern 宿主中暴露的 3 项导出与校验缺陷，并优化模式 A 默认续章概览生成；不改动世界书与本局存档 Schema，历史存档保持 100% 向后兼容重放。

本版仍包含 64 份引擎程序文件，程序指纹更新为 `e429981c0e152c4f07d66e99260f04bc05d73161baa85e028deea40271414b5a`（打包新卡时可将 `v0.8.0` 程序指纹 `984cff2d0cdfb9e5411b5037e9b2b9906ac769a3f30fb594acfc1ef0c67149c1` 追加进 `--compatible`，覆盖 `v0.1.1`～`v0.8.0` 十四代旧程序指纹）。本维护版本为纯引擎与 CLI 源码标签更新，桌面 Studio 安装包沿用 `v0.8.0`。

### 缺陷修复

- **导出 PNG 净化修复（`adapter/repack.mjs`、`adapter/canonize-flow.mjs`）**：`repackCardInMemory()` 新增 `sanitizeCardV2()`，按 `chara_card_v2` 顶层规范白名单（`spec`, `spec_version`, `name`, `description`, `personality`, `scenario`, `first_mes`, `mes_example`, `data`）净化输出对象，显式剥离 SillyTavern 内存角色对象挂载的过期 `json_data` 快照及 `avatar`, `chat`, `date_added` 等宿主私有字段，同时保留导出前的原卡 PNG 封面抓取，消除导出卡体积翻倍与过期数据残留。
- **模式 B 新增角色组叠加续章方案修复（`core/canonize.mjs`、`adapter/canonize-flow.mjs`）**：`buildContinuationPatch()` 支持传入旧局 `baseCatalog` / `baseDecl` 对齐校验旧局快照，为模式 B 新合入的角色组自动补齐续章方案启用项，并在写场景与 `carryoverChanges()` 净差量还原中跳过这些新增角色组，避免静默丢弃续章方案或误清零新角色的初始能力与初始装备。
- **模式 B 空提案拦截（`adapter/canonize-ui.mjs`、`adapter/canonize-flow.mjs`）**：校验未通过、变更勾选尚未重新校验或未勾选任何 AI 提炼条目时禁用「生成并下载新卡」按钮，勾选变更后同步保存待重验状态以防切屏恢复丢失；逻辑层 `exportModeB()` 对空提案一律拒绝静默退化为纯续章出卡，引导切换至模式 A（极速续章）。
- **模式 A 续章自动概览过滤旧前史事件（`core/canonize.mjs`）**：默认续章 `概述` 优先选取本局新确认或新发生的事件摘要（对比开局首条记录或开局时间起点），本局尚无新事件时回退为当前时间与地点简述，不再拼接开局前史预设事件概要。

## [0.8.0] - 2026-12-04

推出**「世界树·合流」全栈续章导出能力**（纯浏览器共享续章内核 + 酒馆桌面/手机全端卡内「本局 → 合流导出」零 WASM 原地重打包 + 第 13 个官方作者 Skill `世界树·合流`）、**配套预设 Gemini / 反代兼容加固**，以及 **Yggdrasill Studio 三连生产力升级**（左/右/底三区统一工具栏与多终端自由编排、编辑器切签保活与 YAML 语义跳转/补全、`Ctrl+P` 语义导航与多世界线推演视图、旧卡兼容指纹导入与带封面 `.png` 打包、作品文件管理/规范模板新建及全库 `format`/`migrate` GUI 入口）；零破坏世界书与本局存档 Schema，历史存档 100% 向后兼容重放（引擎程序文件 64 份，程序指纹 `984cff2d0cdfb9e5411b5037e9b2b9906ac769a3f30fb594acfc1ef0c67149c1`，发布示例卡显式兼容 `v0.1.1`～`v0.7.1` 十三代旧程序指纹）。

> 在线体验见 [Yggdrasill Studio 网页体验版](https://groundgrounder.github.io/Yggdrasill/)。

### 新增

- **共享续章内核**：
  - 拆离零 `node:*` 依赖的 `checker/core.mjs` 与 `core/format-text.mjs`，新增纯 JS 零依赖 `core/sha256.mjs`（FIPS 180-4 SHA-256, CRC32 与 PNG `tEXt(chara)` 读写，兼容非 HTTPS 局域网手机浏览器）。
  - 新增共享续章内核 `core/canonize.mjs`，支持 `.jsonl` / `messages[]` 解析去噪、模式 A 零 LLM 确定性续章固化（含自建玩家收编与动态事件转正）以及模式 B 结构化 JSON 提案转规范 YAML 与冲突消歧。
  - 新增基于静态字面量定位（`adapter/bundle-locator.mjs`）的零 `esbuild-wasm` 原地换核重打包器 `adapter/repack.mjs`，保留原程序指纹与完整 `checker` 强校验，支持导出保留原卡头像的 `.png` 或 `.json` 新卡且 100% 通过 `unpack` 往返校验。
- **酒馆卡内续章导出**：
  - 在「本局」面板顶栏新增响应式「合流导出」入口（不增第 6 个酒馆主按钮，复用酒馆模型连接零 CORS 免填 API Key），提供模式 A 极速续章固化与模式 B AI 提炼合并（分段提炼、`checker` 失败自动定向补修最多 2 轮、勾选预览与 `localStorage` 断点暂存防手机切屏中断）。
  - 开局与打包层正式支持方案级默认玩家（`planOpenings[planID].玩家`），不污染原卡既有方案。
- **第 13 个官方作者 Skill `世界树·合流`（`skills/ygg-canonize/`）**：
  - 原生支持 `v0.7.0` 两层角色基本信息与自建玩家收编，配套零依赖 `scripts/extract-chat.mjs`（支持世界树 `.jsonl` 与 `--allow-plain` 非世界树对话降级、去噪漏斗、冲突预览、旧存档兼容预告与作者拍板硬停），同步更新 Rust 内置 13 Skill 离线快照与文档门禁（49 份文档零断链）。
- **Studio 三区工具栏**：
  - 左/右/底三区统一为单层 `ToolDockRegion`，5 个静态工具（语义/目录/搜索/诊断/改动）与多实例 PTY 终端/配置档平级共处，支持 `+` 添加/移入、标签右键移区/重启/关闭、中键关闭、原生 HTML5 拖拽跨区与顶栏快捷投放。
  - 顶层常驻终端池保证运行中终端跨区迁移零重启、零输出丢失；底栏承载「改动」时自动切换宽屏左右双列差异；中区标签栏新增同名文件父目录消歧、中键关闭、`Ctrl/Cmd+W` 与右键批量关闭（跳过脏文件）。
- **Studio 编辑器增强**：
  - `YamlEditor` 按路径缓存 `EditorState` 与滚动位置实现切签保留 `Ctrl/Cmd+Z` 撤销历史，默认开启自动换行并提供工具栏切换与文件内诊断步进；新增基于世界书引用索引的 YAML `Ctrl/Cmd+点击` 引用跳转与上下文感知轻量补全。
  - `Ctrl/Cmd+P` 支持空格多词分词与事件/角色组/事件串语义直达；`WhatIf` 与 `ContextPreview` 补齐多世界线切换与大项目紧凑搜索选择器；诊断面板支持按文件/按规则分组、直接复制及安全单行发往活跃终端。
- **Studio 打包入口**：
  - 打包弹窗支持直接从旧 `.json`/`.png` 成品卡导入兼容程序指纹，桌面与网页端均支持附带封面导出 `.png` 成品卡（网页端打开 `.png` 成品卡自动继承原封面）。
  - 三端安全文件管理支持新建、批量原子新建、重命名与删除（防路径穿越/符号链接/受保护根目录）；左侧树新增 5 类规范对象模板新建（事件 / `v0.7.0` 两层角色组 / 条目 / 事件串 / 空白文件，创建即通过 `check` 0 错误）与「世界书规范工具」弹窗（图形化预演与自动拍快照安全执行全库 `ygg format` 与 `ygg migrate`）。

### 缺陷修复

- **配套预设反代/Gemini 兼容加固（`presets/yggdrasill.json`）**：将 `chatHistory` 之后 5 条尾部内容项角色由 `system` 改为 `user` 避免裸 `system` 收尾，置空 `new_chat_prompt` 并将 `squash_system_messages` 默认设为 `true`；同步在预设说明与 `docs/06-酒馆适配.md` 补充反代后处理、先封卷再对话与第三方防标记类模块排障指引。

### 发布产物

- `Yggdrasill Studio_0.8.0_aarch64.dmg`（macOS Apple Silicon）
- `Yggdrasill Studio_0.8.0_x64-setup.exe`（Windows x64 NSIS 安装程序）
- `Yggdrasill Studio_0.8.0_x64_en-US.msi`（Windows x64 MSI 安装包）
- `Yggdrasill Studio_0.8.0_amd64.deb`（Debian / Ubuntu x86_64）
- `Yggdrasill Studio-0.8.0-1.x86_64.rpm`（Fedora / RHEL x86_64）
- `Yggdrasill Studio_0.8.0_amd64.AppImage`（Linux 通用 AppImage）
- `sanguo-yanyi-ch01-03.json`（《三国演义·第一至三回》预构建体验卡，内嵌 `v0.8.0` 运行时与卡内续章导出能力，显式兼容 `v0.1.1`～`v0.7.1` 十三代旧程序指纹）
- `yggdrasill.json`（配套模块化可选配套预设，对应 `presets/yggdrasill.json`）

## [0.7.1] - 2026-12-03

`v0.7.1` 修复 `v0.7.0` 两层角色档案与初始能力继承带来的展示回归。酒馆开局面板恢复角色出生年、开局年龄与未出生提醒。酒馆全貌世界树和本地作者视图主画布补齐了继承后的初始能力。世界书与本局存档 Schema 均未改动，历史存档保持 100% 向后兼容重放。

本版包含 41 份引擎程序文件，程序指纹为 `bcd19f81e429687c9af54871b154dc47a034d000e2ec3fbaada0cfcb21fc72ac`。发布示例卡显式兼容 `v0.1.1`～`v0.7.0` 十二代旧程序指纹。

> 在线体验见 [Yggdrasill Studio 网页体验版](https://groundgrounder.github.io/Yggdrasill/)。

### 修复

- **酒馆开局面板出生年恢复**（`adapter/opening.mjs`）。`ygg migrate` 将跨期不变的 `出生年` 上提到角色组的 `基本信息.txt` 后，分期可以省略基本信息或只保留增量。开局面板通过 `resolveEffectiveBasicInfo` 读取合并后的出生年，恢复开局年龄、扮演下拉中的「未出生 · 生于……」标注和逆时登场警示。旧单层档案和分期显式覆写的出生年也继续生效。
- **酒馆全貌世界树显示继承后的初始能力**（`adapter/tree-view.mjs`）。迁移去重后，沿 `前置档案` 继承初始能力的分期通过 `resolveEffectiveInitialAbility` 展示完整的生效值。迷雾模式仍隐藏未公开的角色、分期及其初始能力。
- **作者视图角色汇总对齐**（`view/public/canvas-views.js`）。主画布的「档案初始值」卡片对继承分期显示「有效初始能力（含前置继承）」，有增量时另列「本分期声明初始能力」，全量继承时显示相应提示。「时期档案原文」使用角色组上下文预览两层合并后的基本信息。

### 发布产物

- `Yggdrasill Studio_0.7.1_aarch64.dmg`（macOS Apple Silicon）
- `Yggdrasill Studio_0.7.1_x64-setup.exe`（Windows x64 NSIS 安装程序）
- `Yggdrasill Studio_0.7.1_x64_en-US.msi`（Windows x64 MSI 安装包）
- `Yggdrasill Studio_0.7.1_amd64.deb`（Debian / Ubuntu x86_64）
- `Yggdrasill Studio-0.7.1-1.x86_64.rpm`（Fedora / RHEL x86_64）
- `Yggdrasill Studio_0.7.1_amd64.AppImage`（Linux 通用 AppImage）
- `sanguo-yanyi-ch01-03.json`（《三国演义·第一至三回》预构建体验卡，内嵌 `v0.7.1` 运行时与两层档案结构，显式兼容 `v0.1.1`～`v0.7.0` 十二代旧程序指纹）
- `yggdrasill.json`（配套模块化可选配套预设，对应 `presets/yggdrasill.json`）

## [0.7.0] - 2026-12-03

推出**两层角色基本信息与 `初始能力` 继承体系 + `ygg migrate` 直接迁移**、**Yggdrasill Studio 公开纯静态网页体验版（GitHub Pages 自动部署）**、**事件树初始自动全览与无级对数缩放**、**四层反剧透动态事件标题与进行中事件串隐名**、**玩家控制角色语义统一、世界裁定与失败代价约束及时间回溯机制补强**，以及**稳态重构后的可选配套预设（新增「剧情导向」模块）**；零改动世界书 Schema，保持全部历史存档 100% 向后兼容重放（引擎程序文件 41 份，程序指纹 `2c43f62942356e0db50922733ca6489cb3bd8deef5edaec0663eafc006073ba9`，发布示例卡显式兼容 `v0.1.1`～`v0.6.0` 十一代旧程序指纹）。

### 新增

- **两层角色档案迁移**：
  - 角色档案支持组级 `角色/{角色组ID}/基本信息.txt` 与分期可选增量两层合并（标量覆写、嵌套子字段递归合并、普通列表整表替换且可选列表 `[]` 清空删键、`能力特征.技能补充` 按 `技能ID` 就地替换与 `[]` 清空），旧单层模式 100% 兼容。
  - `初始能力` 沿 `前置档案` 链自顶向下继承覆写（`初始装备` 保持显式不继承）；事件角色位置 `按分支.{分支ID}` 补齐 `角色概要` / `角色定位` 覆写（仅已确认经历与待登记生效，候选事件零泄漏）。
  - 检查器新增 `档案.可上提基本信息`、`档案.重复基线字段` 提示，并按合并态统一核查 500 字预算；新增第 13 个子命令 `ygg migrate`（支持 `--dry-run` / `--multi-only` / `--json`，写入前内存逐分期强校验 + 规范化原子写盘 + 严格幂等）。
  - 同步升级 `view/`、Studio 左侧语义树（`组级`/`增量` 徽章）与 `RolesView`（合并态预览与有效初始能力展示），公开示例 `examples/三国演义` 已完成完整迁移（744 个世界书文件，`0 错误`）。
- **Studio 网页体验版**：
  - 访问 [https://groundgrounder.github.io/Yggdrasill/](https://groundgrounder.github.io/Yggdrasill/) 即可免安装体验，纯浏览器本地运算，不上传任何文件。
  - 默认进入内置《三国演义》可编辑示例（含内存快照与回滚），支持纯本地打开 `.json`/`.png` 成品卡编辑、按需懒加载离线 `esbuild-wasm` 打包下载新卡，以及 Chrome/Edge 本地世界书目录直连；同步提供 `.github/workflows/studio-pages.yml` 自动构建部署工作流。
- **事件树自动全览**：
  - 取消 `30%` 硬下限，新增动态全览下限 `fitScale` 与第 4 档 `overview` 全览微缩密度（紧凑泳道 24–28px，横向零横滚）。
  - 初始打开自动停在全览态，提供对数缩放滑块与等比步进，并支持选中事件优先锚点聚焦缩放。
- **可选配套预设重构（`presets/yggdrasill.json` + `presets/README.md`）**：
  - 彻底移除 3 个空占位条，升级为静态前缀 5 条（含新增「事实防剧透」与「意图归玩家，结果归世界」客观裁定条款）+ 尾部近因 2 条（含新增「尾部稳态锚点」）共 7 条核心稳态提示（总正文约 500 字）。
  - 新增单选分组「剧情导向：紧跟剧情 / 自由探索」（联动 `<事件>` 候选线索、进行中事件串与未竟伏笔），补齐「多人场面调度」「去总结升华」与强化版「原生思考核对」，人称 3 条同步新玩家身份口径，并新增 `presets/README.md` 速查表与 3 套常用组合配方。
- **扮演模式世界裁定约束**：
  - `templates/扮演准则.txt` 新增世界客观裁定与失败代价对冲条款（同时覆盖非玩家角色防越界救场），缓解扮演模式顺从偏置。
  - 启用时间回溯的卡在默认独立状态更新模式下输出面向叙事者的纯正文触发指引（明确禁止对玩家或 NPC 回溯主体强行安排越界脱困或替死），新增仅透出客观 `回溯锚点时间` 与 `回溯锚点地点` 的 `<回溯锚点>` 区块（继续严禁暴露存档名称与说明），并在后台更新程序中明确有效回溯主体死亡优先 `触发回溯` 而非标 `存亡=已故`；未启用时间回溯的卡 100% 零侵入。
- **四层防剧透事件标题**：
  - `确认事件` 与已确认预设事件记录新增向后兼容的可选 `显示标题`（缺省不写键，零世界书 YAML 新字段）；后台后台模型在确认事件时仅据本轮正文与玩家可见事实拟定无剧透短标题。
  - 默认独立状态更新模式路由（`bookkeeping: true`）对候选事件剥离 `事件ID`/`事件标题`/`分支ID`/`分支结果`（保留 `事件概要` 供普通卡承接场景），对已确认经历与待登记优先 `显示标题` 并省略预设 `事件ID`，对进行中事件串隐去 `事件串ID`，且 `findMentions` 支持按 `显示标题` 点名回溯（旧 `<命令>` 模式与 CLI 100% 保持原样）。
  - 玩家本局面板、每楼状态更新条与迷雾世界树统一优先展示 `显示标题`，并对未结束事件串隐藏原始 `事件串ID`（事件串结束后与调试/全貌模式保留完整 ID 与双标题对照）；适配层清洗同时剥离社区预设场外 `<comment>` 注释块及残缺尾标签。

### 变更

- **玩家控制角色语义统一（自建与扮演一致）**：保持 `state` Schema 零变动，统一 `playerID()` / `isPlayerControlled()` 单一事实源；无论自建「玩家」还是扮演原卡角色，一律排在 `<在场角色>` 首位、全档标 `玩家扮演: true` 并在 `<世界状态>` 显式标注 `玩家角色`，同步本局面板与扮演准则去特判。
- **规范文档同步**：同步 `docs/`、`skills/` 与防漂移单测，扩展 `check:docs` 覆盖 `presets/README.md` 与 `app/README.md`（共 47 个文档零断链）。

### 发布产物

- `Yggdrasill Studio_0.7.0_aarch64.dmg`（macOS Apple Silicon）
- `Yggdrasill Studio_0.7.0_x64-setup.exe`（Windows x64 NSIS 安装程序）
- `Yggdrasill Studio_0.7.0_x64_en-US.msi`（Windows x64 MSI 安装包）
- `Yggdrasill Studio_0.7.0_amd64.deb`（Debian / Ubuntu x86_64）
- `Yggdrasill Studio-0.7.0-1.x86_64.rpm`（Fedora / RHEL x86_64）
- `Yggdrasill Studio_0.7.0_amd64.AppImage`（Linux 通用 AppImage）
- `sanguo-yanyi-ch01-03.json`（《三国演义·第一至三回》预构建体验卡，内嵌 `v0.7.0` 运行时与两层档案结构，显式兼容 `v0.1.1`～`v0.6.0` 十一代旧程序指纹）
- `yggdrasill.json`（配套模块化可选配套预设，对应 `presets/yggdrasill.json`）

## [0.6.0] - 2026-12-02

首次正式发布 **Yggdrasill Studio 独立桌面作者工坊（Windows / macOS / Linux + NixOS Flake，零 Node.js 运行）**，并同步修复配套可选配套预设的人称视角玩家身份锚定问题；引擎运行时零改动，程序指纹保持 `v0.5.1`（`2d89fdebf4cb41eb1f79bf4215c9e478965b2c2af7b8273c06c2370606b83390`）不变，对全部历史存档保持 100% 重放兼容。

### 新增

- **Yggdrasill Studio 独立桌面作者工坊（三端零 Node.js 安装包 + NixOS Flake）**：
  - 基于 **Tauri 2 + Rust 原生安全 I/O + WebView 内嵌纯 JS 域引擎 + 离线 `esbuild-wasm`** 架构，安装包运行期不依赖也不探测宿主机 Node.js。同步提供 Linux（`.deb` / `.rpm` / `.AppImage`）、macOS Apple Silicon（`.dmg`）、Windows x64（NSIS `.exe` / WiX `.msi`）安装包，以及 NixOS / Nix 统一 Flake 分发（`nix profile add github:groundgrounder/Yggdrasill`）。Linux 端文件对话框经 `xdg-desktop-portal` 原生门户调用，macOS 端使用原生面板，Windows 端使用 `IFileDialog` 与 ConPTY。
  - **Windows 端验证口径说明**：已完成三端 GitHub Actions CI 编译打包、跨平台安全守卫与批处理自动化测试，欢迎社区真机使用反馈。
- **新建项目工作流**：
  - 顶栏提供图形化「新建项目」（与 `ygg init` 100% 等价）及「打开成品卡」工作流，支持对 JSON / PNG 世界树成品卡执行纯静态校验并直接解包为本地可编辑项目目录，附最近打开工作区记录与未保存脏标签切换保护。
- **三栏可拉伸工作台**：
  - 左栏集成语义树、目录树与全文搜索，中栏提供 CodeMirror YAML 编辑器（含外部文件变更监听、SHA-256 冲突保护与自动排版），右栏展示实时静态/抽样诊断与快照差异审阅；左/右/底三栏支持指针拖拽与键盘调整宽度/高度并保存偏好，双击恢复默认。
- **事件树弹性分支布局**：
  - 事件树支持弹性序列分支布局（顺序事件同行排布、分支与互斥换行分层、SVG 主干/分支/汇合连线），内置 `30%–150%` 二维缩放与紧凑鸟瞰卡片、`Ctrl/Cmd+滚轮` 及触控板捏合光标定点缩放、画布拖拽平移与泳道折叠。
  - 集成事件树、局部关系交互连线图、角色汇总、如果推演、上下文预览与外观预览共 6 套内建视图，切换标签时保持挂载状态并还原滚动位置，不丢当前筛选与缩放上下文。
- **全库快照回滚**：
  - 自动维护项目外会话快照目录，支持手动打快照、查看单文件逐行差异，以及单文件或整场工作区的整场原子回滚。
- **作者 Skill 同步**：
  - 顶栏「Skill 与指南」采用 Rust 纯 `rustls` 单次显式拉取并内置构建期离线快照兜底（零静默后台联网），按需将 12 套作者 Skill 写入 `.agents/skills/`（可选 `.claude/skills/`）且不覆盖用户自定义 Skill，并将官方《作者指南》镜像至项目 `世界树文档/` 供只读查阅（不污染 `世界书/` 检查与打包）。
- **离线打包角色卡**：
  - 构建期嵌入 40 份程序源文件与离线 `esbuild.wasm`，支持桌面端零外链直接打包角色卡，并与 `ygg pack` CLI 保持输出等价校验。
  - 底部内置基于 `portable-pty` 与 `xterm.js` 的常驻 PTY 终端（`Ctrl/Cmd+J` 隐藏不销毁底层进程），内置常用 `ygg` 快捷命令并支持自定义终端配置档。

### 修复

- **配套预设人称条目锚定玩家身份并隔离其余在场人物**：更新可选配套预设 `presets/yggdrasill.json` 中的 `人称：第一人称`、`人称：第二人称`、`人称：第三人称` 条目，明确以 `<在场角色>` 中标为 `角色组ID: 玩家` 或 `玩家扮演: true` 的角色（若无则以用户人设为准）作为单一视角锚点，其余在场人物一律按独立身份以姓名或第三人称「他/她」叙述，修复开启第二人称或第一人称时混淆玩家与原作主角身份的问题。

### 发布产物

- `Yggdrasill Studio_0.6.0_aarch64.dmg`（macOS Apple Silicon）
- `Yggdrasill Studio_0.6.0_x64-setup.exe`（Windows x64 NSIS 安装程序）
- `Yggdrasill Studio_0.6.0_x64_en-US.msi`（Windows x64 MSI 安装包）
- `Yggdrasill Studio_0.6.0_amd64.deb`（Debian / Ubuntu x86_64）
- `Yggdrasill Studio-0.6.0-1.x86_64.rpm`（Fedora / RHEL x86_64）
- `Yggdrasill Studio_0.6.0_amd64.AppImage`（Linux 通用 AppImage）
- `sanguo-yanyi-ch01-03.json`（《三国演义·第一至三回》预构建体验卡，内嵌 `v0.6.0` 清单 / `v0.5.1` 同款程序指纹，兼容前十代旧程序指纹）
- `yggdrasill.json`（配套模块化可选配套预设，对应 `presets/yggdrasill.json`）

## [0.5.1] - 2026-12-02

聚焦酒馆动态开场白预设兼容与跨平台打包修复的维护更新：动态开场白改为优先套用当前激活酒馆预设并跟随宿主逐段输出开关，补齐内部静默生成防误杀与纯思考块判空保护，同时修复 Windows 平台 `ygg pack` 调用 `esbuild` 失败问题；零改动本局 `state` Schema，对全部历史存档保持 100% 重放兼容。

### 修复

- **动态开场白预设兼容**：
  - `adapter/runtime.mjs` 的 `generateOpening()` 在宿主提供酒馆助手 `generate` 时，优先调用 `generate()` 套用用户当前激活的酒馆预设（通过 `overrides: {chat_history: {prompts: []}}` 屏蔽开局首楼静态封面，并以单条 `injects` 在 `depth: 1`、`should_scan: false` 一次性注入开局路由上下文，同时将 `user_input` 明确为第一幕开篇指令），解决此前 `generateRaw` 绕过预设导致沉重/敏感原作节点被严格审查模型拦断及开局首楼与后续楼层文风割裂的问题；旧版酒馆助手或极简宿主缺失 `generate` 时自动降级回 `generateRaw`，不新增强制宿主权限项。
  - 动态开场白（预设路径与降级路径）改为只读跟随宿主当前逐段输出开关（依次读取 `chatCompletionSettings.stream_openai`, `oai_settings.stream_openai`，未配置时默认 `true`），不再硬编码 `should_stream: false` 引发宿主配置副作用或长思考推理模型整段等待超时；后台状态更新调用 `callKeeper()` 保持原整段返回不变。
  - `adapter/events.mjs` 收口 `GENERATION_AFTER_COMMANDS` 在状态更新/生成期间对内部静默生成的放行条件（兼容 `type === 'quiet'`、非空 `options.quiet_prompt` 与空 `options`），防止 `generate()` 在动态开局提交期间误触发 `stopHostGeneration()` 自杀，同时保持对玩家抢发消息的拦截与常规状态更新期间的队列等待。
  - `adapter/commands-parser.mjs` 为 `extractStoryText()` 增补可选 `{fallbackToBase = true}` 参数（默认行为 100% 不变）；`generateOpening()` 启用 `{fallbackToBase: false}` 拦截纯思考块（含 prefill 单独闭合标签无尾正文）或纯装饰杂项输出并按 `开局.生成失败` 回退封面与草稿，含实质正文时原样保留完整文本保存（正文指纹与预设折叠正则一致），开局状态更新前仍经只读清洗剥离装饰块。
- **修复 Windows 平台 `ygg pack` 调用 `esbuild` 失败**：`adapter/pack.mjs` 由执行 `node_modules/.bin/esbuild` 子进程改为直接调用本地 `esbuild` JS API，消除跨平台可执行垫片差异与临时 metafile 文件依赖。

### 发布产物

- `sanguo-yanyi-ch01-03.json`：内置公开示例《三国演义·第一至三回》预构建角色卡（内置 `v0.5.1` 运行时、酒馆内嵌只读世界树视图与示范古风主题「演义丹青」，显式兼容 `v0.5.0`, `v0.4.1`, `v0.4.0`, `v0.3.1`, `v0.3.0`, `v0.2.1`, `v0.2.0`, `v0.1.3`, `v0.1.2` 与 `v0.1.1` 十代旧程序指纹，纯玩家可直接导入 SillyTavern 试玩）。
- `yggdrasill.json`：模块化可选对话补全预设（对应仓库 `presets/yggdrasill.json`）。

## [0.5.0] - 2026-11-30

推出**动态伏笔（待兑现线索）完整功能、动态事件召回与知情边界升级，以及扮演期核心参与者在场物理防分身机制**，并修复动态事件撞名丢变化、回溯楼层伏笔误报与重试防倒退保护缺口；全部新增字段均为可选且缺省零侵入，对全部历史存档保持 100% 重放兼容。

### 新增

- **动态伏笔（待兑现线索）完整功能**：
  - 本局新增可选顶层列表 `动态伏笔`（缺省省略、清空即删键，兼容全部历史存档）与三操作协议命令（`新增`/`更新`/`完结`），原生接入时间回溯存档点快照与回滚；活跃软上限 12 条，超额时按非临期优先、更新时间与创建时间确定性自动归档最旧项，不会因满额阻断写入。
  - 路由新增 5 级按需召回（到期窗口 → 点名 → 当前地点 → 在场角色 → 提及角色，默认预算 4 条 / 1500 字符）；带 `预计时间` 的伏笔仅在预计时间当日及逾期 7 日内享最高优先级并标 `状态: 已到期`，超期第 8 日起自动回落普通活跃态防永久霸屏；无活跃伏笔时上下文与审计不影响。
  - 后台状态更新接入 `动态伏笔` Schema（兼容省略空列表的旧格式与提示词 JSON 响应）、规则与写入严格校验（已启用角色、扮演模式禁「玩家」、地点库与纪年），「更新」留空字段不误清原值；单条非法自动隔离，排在 `设立存档点` 之前且受 `触发回溯` 单命令隔离约束。
  - 玩家「本局」面板在经历页签新增「未竟线索」条目卡片（含 `已到期` 徽章与相关角色/地点/时间胶囊，无伏笔时 0 DOM 变动，不计入「经历」与「角色」计数），提供**纯本地直接「完结」按钮**（0 次模型调用、经全套状态与审计守卫直接保存并即时刷新上下文）；每楼记录同步输出新增/更新/完结/自动归档四类伏笔摘要；默认后台更新叙事规则补充自然推进已到期伏笔的轻提醒。
- **动态事件召回升级**：
  - 动态事件新增可选 `地点`（仅在命令显式携带时保存保旧存档逐字节重放兼容；酒馆后台更新转换层按本轮新地标或当前地标确定性自动填充，不增加后台模型额外字段）与 `关键词`（0–3 个简短检索词）；路由同步支持动态事件按当前直接地标、关键词点名及「提及角色经历」召回。
  - 路由「近期动态」同日事件改按写入逆序保序（消除同日按汉字码点倒挂），并允许无特定参与者的本局世界级动态事件（`实际参与者: []`）进入「近期动态」（仍略过指定了非在场参与者的个人动态）；已确认动态事件经历按需透传非空 `实际参与者`，明确在场与不在场角色的知情边界。
  - 酒馆内嵌世界树视图同步透传动态事件 `地点` 与 `关键词`、支持按地点/关键词检索，并将动态事件地点纳入地点图鉴解锁；玩家面板「经历」对带地标动态事件附注 `〔地标〕`。
- **在场物理防分身机制**：
  - 扮演期中，当预设事件声明了非空 `地点` 且至少一位核心参与者正与玩家同行在场于互不相交地标时，协议自动判该事件为 `不适用`（原因 `核心参与者正与玩家同行于别处`），既不推入候选也不在窗口过期后后台分身 `自动确认`；上下级包含地点正常放行，角色离场（`在场: false`）后立即恢复完整幕后自主性，封卷行为保持不变。同步在写作规范与建卡 Skill 中补充初见类事件使用 `none: [{角色已出场: ...}]` 门槛的指引。

### 修复

- **修复动态事件重名静默丢失 `变化`**：后台更新事实区按需注入最多 8 条逆序「近期动态事件」（无动态事件省略），命令转换层拦截与已有动态事件及同轮自身的重名冲突，防止落入协议幂等跳过分支导致 `变化` 无声丢失并误报状态更新成功。
- **修复时间回溯楼层摘要误报伏笔变动**：触发时间回溯的楼层跳过动态伏笔差量对比，不再将回溯撤销的失败周目伏笔误报为「完结伏笔」或将存档点恢复的旧伏笔误报为「新增伏笔」。
- **自动修补防倒退保护**：`lostEffects()` 递归核对 `世界` 变量/剧情标记、各角色字段（含装备、关系、存亡与体貌变化）及 `动态伏笔` 逐项字段，阻止重试时保留动态事件 ID 却丢弃 `变化` 或更新伏笔丢字段的静默退化；`canIncrementalRepair()` 收窄时间错误正则并排除时间回溯失败，不再因伏笔预计时间非法误禁增量修补。
- **修复同地标切换子场景被忽略**：状态更新输出 `地点.地标` 留空但给出不同 `地点.场景` 时，自动沿用当前合法地标更新场景短语。

### 发布产物

- `sanguo-yanyi-ch01-03.json`：内置公开示例《三国演义·第一至三回》预构建角色卡（内置 `v0.5.0` 运行时、酒馆内嵌只读世界树视图与示范古风主题「演义丹青」，显式兼容 `v0.4.1`, `v0.4.0`, `v0.3.1`, `v0.3.0`, `v0.2.1`, `v0.2.0`, `v0.1.3`, `v0.1.2` 与 `v0.1.1` 九代旧程序指纹，纯玩家可直接导入 SillyTavern 试玩）。
- `yggdrasill.json`：模块化可选对话补全预设（对应仓库 `presets/yggdrasill.json`）。

## [0.4.1] - 2026-11-30

聚焦酒馆真机正文排版修复、配套预设重构与第三方社区预设免配置兼容的维护更新；零改动本局 `state` Schema，对全部历史存档保持 100% 重放兼容。

### 新增

- **第三方社区预设免配置只读兼容层**：
  - 适配层在后台状态更新、动态开局状态更新、手动修补与路由提及扫描前，对正文与用户输入执行纯内存只读清洗（不会改写聊天原文与楼层指纹，不影响原预设的叙事与破限流程，对纯正文逐字节不变）：自动剥离常见正文思维链（含 assistant prefill 顶开标签仅余单独闭合 `</think*>` 的开头思考段）、行动选项、总结/状态/世界日志/平行线/折叠块与 HTML 杂项，并对 `<content>`/`<game>`/`<story_scene>` 正文容器保留正文剥壳保留故事文本，带非空回退守卫。
  - 后台更新系统提示词补齐忽略预设附带思考、选项、平行线与装饰栏的兜底规则。
  - 正文对白高亮自动跳过 `<details>`/`<summary>`/`<button>`/`<select>`/`<option>`/`<svg>`/`<noscript>`/`<iframe>` 及 `role="button"`/`contenteditable="true"`/`data-ygg-ignore` 等组件子树，防止穿透社区预设折叠块或交互按钮。

### 变更

- **重构配套可选配套预设（`presets/yggdrasill.json`）**：
  - 按克制自然、正向引导、单一职责与不复读运行时协议的原则重构为轻量模块化预设（补齐 `personaDescription` 标准占位，共 51 项条目，零正则侵入、零正文思考/选项/状态块）。
  - 默认仅启用 5 条核心提示（主提示：叙述者、玩家主权、角色自主、自然白描、自适应字数，合计 288 字）；其余互动微调、去八股（去翻案句式、去套路反应、去修饰堆砌、自定义空槽）、节奏、对白、人称、文风、尺度、繁體中文、字数档位与原生思考核对全部默认关闭（零上下文占用），按需开启。

### 修复

- **修复 `iframe` 环境正文美化**：`adapter/ui.mjs` 新增 `resolveHostDocument()` 优先解析宿主主页面文档（依次经 `$('#chat'/'body'/'head')[0]?.ownerDocument` 与同源 `parent.document` 解析并附 jQuery 集合兜底），修复脚本运行在隔离 `iframe` 时 `installStyle()` 与 `applyProseAppearance()` 命中空文档导致正文美化、对白高亮与切换主题不同步的问题；同步在 `renderFloors()` 的待开局、待升级与只读态早退分支补调正文美化（权限不足态保持不触碰宿主正文）。
- **修复未出生角色负年龄显示**：`adapter/view.mjs` 的 `ageOf()` 补齐 `now >= born` 守卫，出生年晚于当前时间时与路由一致省略负岁数；开局前端扮演下拉列表按当前开局时间附注角色年龄或「未出生 · 生于<出生年>」，并在选中未出生角色时展示非阻断警示（不拦截封卷，保留逆时穿越二创自由度）。

### 发布产物

- `sanguo-yanyi-ch01-03.json`：内置公开示例《三国演义·第一至三回》预构建角色卡（内置 `v0.4.1` 运行时、酒馆内嵌只读世界树视图与示范古风主题「演义丹青」，显式兼容 `v0.4.0`, `v0.3.1`, `v0.3.0`, `v0.2.1`, `v0.2.0`, `v0.1.3`, `v0.1.2` 与 `v0.1.1` 八代旧程序指纹，纯玩家可直接导入 SillyTavern 试玩）。
- `yggdrasill.json`：新版模块化可选对话补全预设（对应仓库 `presets/yggdrasill.json`）。

## [0.4.0] - 2026-11-29

推出**角色存亡生命周期、局内动态体貌覆写与作品无关的通用时间回溯（存档点）机制**，并修复状态更新器将到事件饿死与世界书独占装备易主提示词缺口；全部新字段与声明均为可选且缺省零侵入，对未启用世界书与全部历史存档保持 100% 重放兼容。

### 新增

- **角色存亡生命周期**：
  - 角色一层骨架新增可选字段 `存亡`（枚举 `存续` / `已故` / `退场`，缺省即 `存续`）：角色在正文内明确死亡或永久退场后，状态更新写入 `已故` 或 `退场` 时协议自动令其离场，`写场景` 拒绝将非存续角色拉回在场；其作为核心参与者的未确认预设事件按 `不适用` 退回候选池（而非永久排除），兼容后续复活或时间回溯恢复；条件系统支持 `角色状态` 引用 `存亡`，「本局」面板角色卡展示对应徽章并将已故/退场角色纳入「不在场」列表，每楼摘要清晰呈现存亡变化。
  - 角色一层骨架新增可选文本集合 `体貌变化`（缺省省略）：用于记录局内发生的长期外伤、残缺、易容、变装或重塑；路由原样透传并在 `templates/角色通用约束.txt` 明确规则——存在 `体貌变化` 时优先覆写静态档案中的 `稳定体貌`，每楼摘要与「本局」面板同步展示。
- **通用时间回溯体系（可选声明 `设定/时间回溯.yaml`）**：
  - **内核私密记忆路由**：新增可选声明 `设定/时间回溯.yaml`（支持 `启用`、`回溯主体`、带 `<主体>` 动态占位的 `跨周目保留字段`、`存档点策略`、`私密记忆上限`），`ygg check` 自动校验全部配置项与保留路径合法性；新增 `设立存档点` 与 `触发回溯` 协议命令（完整快照涵盖 `世界` / `角色` / `事件` / `待定项`，回溯走独立事务路径防止 `pending` 与排斥污染，保留跨周目白名单字段并按条数/字符上限记录私密记忆）。路由新增独立 `<回溯记忆>` 区块，仅在回溯主体在场时注入，默认不会向叙事模型暴露当前存档点信息。
  - **酒馆回溯适配**：
    - 启用时间回溯的卡在开局首楼开局（预设、动态自动生成/提示扩写/手写、开局首楼重记与修补）自动保存 `{设立存档点: {名称: '开局存档点'}}`。
    - 状态更新器条件化附加回溯规则、当前存档点事实与 `时间回溯` Schema；遇 `操作 === '触发回溯'` 实施**单命令隔离**，彻底跳过失败周目同轮常规命令并完成数值/装备类型转换；未启用卡提示词与 Schema 保持 100% 不变。
    - 「本局」面板在启用卡顶部状态卡下方渲染存档点状态条（显示当前存档点与累计回溯次数），提供「设立存档点」与「回溯至存档点」双按钮，经二次确认后纯本地追加命令至最新助手楼并确定性重放（**0 次模型调用**），世界树迷雾视图随 `state.事件` 自动恢复未发生态；存在私密记忆时展示玩家可见的「回溯记忆」分区，每楼记录清晰展示存档点与回溯摘要。
    - B 级世界书升级白名单同步支持 `时间回溯.当前存档点.世界.剧情标记` 纯增补安全升级；未启用时间回溯的旧存档遇仅新增 `设定/时间回溯.yaml` 的新世界书自动判 A 级零误锁。

### 修复

- **后台更新将到事件修复**：修复 `adapter/bookkeeper.mjs` 的 `upcoming()` 将窗口内 `不适用` 事件混入排序队列导致真正 `未到` 事件被挤占的缺陷——`将到的事件` 仅收录真正 `未到` 事件，窗口内暂不可确认事件拆分为独立 `窗口内暂不可确认事件` 列表并标注原因（门槛未满足 / 核心参与者已故或退场）；同步向后台更新事实补齐世界书 `唯一: true` 装备的 `当前持有唯一装备` 清单，并在规则中明确世界书独占装备自动剥离原主与本局自定义装备显式移交的区别。
- **项目状态声明清单同步**：`core/project-status.mjs` 改为直接复用 `core/contract.mjs` 导出的 `DECLARATION_FILES` 与 `REQUIRED_DECLARATIONS`，消除与新增声明文件 `时间回溯` 的清单漂移。

### 发布产物

- `sanguo-yanyi-ch01-03.json`：内置公开示例《三国演义·第一至三回》预构建角色卡（内置 `v0.4.0` 运行时、酒馆内嵌只读世界树视图与示范古风主题「演义丹青」，显式兼容 `v0.3.1`, `v0.3.0`, `v0.2.1`, `v0.2.0`, `v0.1.3`, `v0.1.2` 与 `v0.1.1` 七代旧程序指纹，纯玩家可直接导入 SillyTavern 试玩）。
- `yggdrasill.json`：可选对话补全预设（对应仓库 `presets/yggdrasill.json`）。

## [0.3.1] - 2026-11-29

聚焦真机试玩交互体验与大卡开局纯净度的维护更新：彻底隔离封卷前史与本局经历、收紧世界树迷雾防剧透红线并收敛路由上下文，将动态开局提交改为本地校验后立即关窗并在开局首楼展示实时进度态，同时修复 `ygg unpack` 主题长标量 80 列折行问题；零改动楼层记录与本局 Schema，对全部历史存档保持 100% 重放兼容。

### 变更

- **前史隔离机制**：
  - **「本局」面板前史隔离**：按 `记录.时间 <= 开局时间` 精确识别封卷前史，将「经历」分区拆分为只展示局内互动的「本局经历」与默认折叠的「开局前史（N）」两段（顶栏计数同步只计局内经历，扮演亲历事件附「亲历」徽章）；「此刻 → 进行中事件串」改为仅展示与当前地点或在场角色相关、或含本局推进记录的活跃事件串并统一采用「已发生」文案；开局首楼状态更新条以封卷前史为基线隔离历史事件刷屏。
  - **「本局 → 世界树」迷雾模式防剧透收紧**：迷雾模式默认隐藏全部开局前史事件（仅当玩家扮演角色亲历该事件时允许作为本人既往记忆展示并标「前史」徽章），同步屏蔽未揭示的前史角色与条目图鉴解锁，并折叠局部关系卡片避免泄露前置/下游事件名；「全貌模式」保持完整展示并可按需勾选过滤前史。
  - **叙事路由上下文收敛**：收紧地点相关经历为直接地标匹配（移除上级区域级联召回，防止长篇大卡把同大区无关事件塞进预算）；在已确认/待登记经历输出中仅当在场角色含知情参与者时保留 `隐秘信息`，无人知情时直接裁剪；「进行中事件串」同步按当前地点、在场参与者或本局推进过滤。
- **动态开局异步提交**：
  - 点击「提交开局」后先在弹窗内同步执行全部本地校验，失败时原地刷新 `.ygg-opening-error` 红框并保持弹窗打开（零模型调用）；`预设` 模式保持原地秒级保存。
  - `自动生成`、`提示扩写`、`手写` 三类动态模式在本地校验通过后，自动暂存草稿并**立即关闭开局弹窗**，开局首楼切换为带脉冲动效的进度卡（依次展示「正在生成开场白…」「正在开局记账…」），并在队列前即时拦截提前发送消息与重复重开弹窗。
  - 生成或状态更新失败时完整保留原封面与草稿，在开局首楼展示实际失败原因与「重新设置开局」按钮；切聊或删楼时立即清除进度态与 `keepingFloor` 并中止后台后台更新重试，零跨聊天状态污染。

### 修复

- **`ygg unpack` 主题标量折行修复**：`core/yaml.mjs` 的 `stringifyYaml` 支持透传可选参数，`adapter/unpack.mjs` 导出 `外观/主题.yaml` 时禁用 80 列折行（`{lineWidth: 0}`），确保超百字符 CSS 字体栈保持单行并直接通过校验；同步增强 `skills/ygg-theme/scripts/theme-tool.mjs` 的零依赖 YAML 解析器，支持手工折行的跨行单引号与双引号标量折叠解析，同时维持重复键拦截与未闭合引号报错。

### 发布产物

- `sanguo-yanyi-ch01-03.json`：内置公开示例《三国演义·第一至三回》预构建角色卡（内置 `v0.3.1` 运行时、酒馆内嵌只读世界树视图与示范古风主题「演义丹青」，显式兼容 `v0.3.0`, `v0.2.1`, `v0.2.0`, `v0.1.3`, `v0.1.2` 与 `v0.1.1` 六代旧程序指纹，纯玩家可直接导入 SillyTavern 试玩）。
- `yggdrasill.json`：可选对话补全预设（对应仓库 `presets/yggdrasill.json`）。

## [0.3.0] - 2026-11-29

推出**酒馆内嵌只读世界树视图**：玩家无需命令行解包，在 SillyTavern 内打开「本局 → 世界树」即可只读浏览事件树、局部因果关系以及角色与条目图鉴，默认迷雾模式严格防剧透，并可在设置中经二次确认开启命运全貌；对全部历史存档保持 100% 重放兼容。

### 新增

- **酒馆「本局 → 世界树」只读页签**：
  - 集成于现有「本局」弹窗顶栏页签，保持 5 个酒馆脚本操作按钮（`开局`、`本局`、`重新记账`、`设置`、`本轮上下文`）精简不变；切入世界树页签时在桌面宽屏自动保宽展开，在窄屏与移动端响应式折为单列视图，全部样式经 `.ygg-tree-*` 隔离并兼容第三方酒馆美化主题。
  - 图分析与引用索引严格按需懒加载并在内存中缓存：脚本启动、切换聊天或仅查看「本局」其他分区时零计算开销，首次点开「世界树」页签后仅构建一次静态图索引并实时叠加当前局状态。
- **默认迷雾模式**：
  - 默认进入迷雾模式，在数据投影层即硬裁剪未确认事件、未选分支、隐秘信息、候选/已排除状态、未登场角色、后续未生效分期档案与未探索条目，仅展示已走过的路径与不透明迷雾进度计数；视图内不放置剧透按钮，仅底部保留极淡提示。
  - 「设置 → 显示」新增与「调试」严格独立的选项「窥探命运全貌」（默认关闭）；勾选时弹出二次确认框（“确定要窥探仍未抵达的命运吗？” / `拨开迷雾` / `止步于此`），取消或关闭即刻回退且零写入，随时可关闭恢复迷雾模式。
- **全貌模式只读视图**：
  - **事件树**：按事件串、独立事件与本局动态事件组织时间轴，实时叠加 `已发生`（附实际时间与所走分支）、`待登记`、`候选`、`已排除`、`未触达` 与静态 `不可达` 状态徽章，支持关键词搜索与按事件串/参与者/主类型/本局状态多维筛选。
  - **事件详情视图**：点击任意事件查看完整元数据、门槛、全部分支与变化表、角色位置及上下游前置/排斥/关联关系，支持点击关联事件自动定位跳转。
  - **图鉴只读视图**：完整只读浏览全部角色组的版本、全分期档案与事件变化摘要，以及按世界书声明库分组的全部条目与探索状态。

### 发布产物

- `sanguo-yanyi-ch01-03.json`：内置公开示例《三国演义·第一至三回》预构建角色卡（内置 `v0.3.0` 运行时、酒馆内嵌只读世界树视图与示范古风主题「演义丹青」，显式兼容 `v0.2.1`, `v0.2.0`, `v0.1.3`, `v0.1.2` 与 `v0.1.1` 五代旧程序指纹，纯玩家可直接导入 SillyTavern 试玩）。
- `yggdrasill.json`：可选对话补全预设（对应仓库 `presets/yggdrasill.json`）。

## [0.2.1] - 2026-11-29

围绕第三方酒馆美化主题兼容、大卡开局依赖与近期动态路由、以及酒馆操作按钮精简的维护更新，对全部历史存档保持 100% 重放兼容。

### 变更

- **精简酒馆脚本操作按钮文案**：去掉 5 个酒馆脚本按钮的「世界树：」前缀，统一精简为 `开局`、`本局`、`重新记账`、`设置`、`本轮上下文`，并同步事件监听、界面引导文案、单测与文档（Toast 提示标题、弹窗标题、脚本名「世界树」及局部正则名「世界树：隐藏命令」保持不变）。
- **经历路由新增「近期动态」限量提权档位**：在 `core/router.mjs` 的经历优先级中，于「候选前置」之后、「当前地点」之前新增「近期动态」档位（限量 `min(2, floor(经历.条数 / 2))`，仅覆盖已确认且含在场参与者的动态事件并排除 `初次登场·*`），防止长对话大卡中最新发生的互动记忆被历史预设事件挤出预算；零改动 `state.事件` 数据结构，同步更新 `docs/05-路由.md` 与 `docs/参考/路由.md`。

### 修复

- **第三方酒馆美化主题 CSS 兼容性修复**：修复在常见第三方 SillyTavern 美化主题下的 5 处样式冲突——透明 `--SmartThemeBorderColor` 导致边框与分割线隐身、含 `.ygg-panel` 的宽弹窗被宿主样式压窄（增加保宽保护与 `@container` 响应）、弹窗标题被强制居中、正文美化段落字体/字号/行距/引用块/分割线被宿主规则覆盖，同时确保关闭正文美化时 100% 让权给宿主主题；同步微调《三国演义》示范主题样式并新增回归测试。
- **大卡开局传递前置依赖闭合**：增强 `adapter/opening.mjs` 的 `requiredOpeningGroups()`，沿生效历史选择对前置事件与分支门槛执行带极性翻转的传递闭包展开（准确处理 `all`, `any` 交集、`none` 取反与环路防护），同步纳入必经前置事件的核心参与者与正向 `角色启用` 依赖，避免玩家在开局界面误关上游必选角色导致封卷失败。

### 发布产物

- `sanguo-yanyi-ch01-03.json`：内置公开示例《三国演义·第一至三回》预构建角色卡（内置 `v0.2.1` 运行时与示范古风主题「演义丹青」，显式兼容 `v0.2.0`, `v0.1.3`, `v0.1.2` 与 `v0.1.1` 四代旧程序指纹，纯玩家可直接导入 SillyTavern 试玩）。
- `yggdrasill.json`：可选对话补全预设（对应仓库 `presets/yggdrasill.json`）。

## [0.2.0] - 2026-11-28

推出声明式多前端主题引擎与正文美化、第 12 个官方 Skill「世界树·前端」、成品卡纯静态解包（`ygg unpack`）与 `ygg view` 纯内存只读看卡能力，同步完成酒馆运行界面视觉重构、事件树原子化防拼盘规则与全部 12 个作者 Skill 的规范盲区收口。

### 新增

- **声明式主题引擎**：
  - 内置 4 套可热切换主题（`modern` 现代工具、`classic` 典雅书卷、`fantasy` 奇幻手札、`cyber` 赛博终端）与 3 种每楼形态（`bar` 紧凑条、`card` 场景抬头卡、`minimal` 极简细条）。
  - 支持助手楼纯 DOM 正文美化与对白高亮（包裹 `“…”` / `「…」` / `『…』` 并跳过代码块与链接，不会改写聊天原文）。
  - 设置页新增独立「外观」分区（存储于 `世界树·外观`，支持按 `卡ID` 覆盖），提供主题/形态切换、字号与行距滑块及经安全净化与 64 KB 限额的自定义 CSS。
  - `ygg pack` 支持打包项目级 `<项目目录>/外观/` 声明式主题包至 `bundle.themes`（零任意 JS、零外链、严格作用域隔离，且不计入 `世界书哈希`，更新主题不破坏旧存档）。
- **官方 Skill「世界树·前端」（`skills/ygg-theme/`）**：
  - 新增 `世界树·前端` Skill，内置零依赖主题校验与离线单文件预览脚本 `theme-tool.mjs`（支持暗/亮双模式与移动端预览）。
  - 为公开示例《三国演义》新增示范古风主题「演义丹青」（`examples/三国演义/外观/`，主题 ID `sanguo-scroll`）。
- **成品卡静态解包**：
  - 新增第 12 个命令行子命令 `ygg unpack <角色卡文件> -o <输出目录> [--force] [--json]`，不执行代码还原世界树打包的 JSON 或酒馆导出的 PNG 角色卡（支持 `tEXt` / `zTXt` / `iTXt`，优先 `ccv3` 回退 `chara`），完整输出 `世界书/`、`卡面.yaml` 及可选 `yggdrasill.yaml`、`外观/`、`封面.png`，并实时重算 `世界书哈希` 逐字节核验；遇非世界树卡明确提示改用 `世界树·迁移`。
  - `ygg view` 扩展支持直接打开世界树成品卡（位置参数或 `--card <角色卡文件>`），纯内存只读浏览事件树、局部关系、角色汇总、如果视图、上下文预览与台词统计，全写接口统一返回 HTTP `403`。
- **事件树原子化规则**：
  - 在 `docs/写作规范.md` 与对应作者 Skill 中固化事件树原子化、四条机械拆拼盘一票否决测试及「真因果」与 `核心参与者` 五重机制约束。
  - `ygg check` 新增 3 条提示级规则：`事件.自动确认偏高`、`事件.疑似拼盘`、`事件.世界事件含核心参与者`；`ygg-playtest` 探针扩展 `eventTreeHealth` 结构健康度统计。

### 变更

- **酒馆运行界面升级**：将开局弹窗、每楼状态条、本局面板、设置与修补弹窗整体重构为暗/亮自适应的现代工具风；取消新对话自动弹出开局面板，改为开局首楼下方渲染「打开开局」引导卡手动触发（或经顶栏「世界树：开局」打开）。
- **作者 Skill 规范收口**：全量修补 12 个作者 Skill 与共享参考页 21 类规范盲区，补齐自包含参考页硬契约并接入契约防漂移测试；同步重写与对齐根 README、作者指南、规范正本、命令与检查规则及作者视图文档。

### 修复

- **作者视图局部关系图排版修复**：修复 `ygg view` 局部关系图在宽屏视口下 SVG 连线错位、箭头被卡片遮挡以及切换层数时导航徽标未刷新的问题。
- **辅助脚本校验缺陷修复**：修复 `mount-card.mjs` 停用角色组影响测算遗漏分支门槛、事件串级联与嵌套 `none` 极性翻转的问题；修复 `theme-tool.mjs` 允许重复 YAML 键通过及静默忽略未知顶层键的问题。

### 发布产物

- `sanguo-yanyi-ch01-03.json`：内置公开示例《三国演义·第一至三回》预构建角色卡（内置 `v0.2.0` 运行时与示范古风主题「演义丹青」，显式兼容 `v0.1.3`, `v0.1.2` 与 `v0.1.1` 程序指纹，纯玩家可直接导入 SillyTavern 试玩）。
- `yggdrasill.json`：可选对话补全预设（对应仓库 `presets/yggdrasill.json`）。

## [0.1.3] - 2026-11-28

新增大型卡打包后五维离线试玩验收 skill、开局设定按卡保存与动态开局首楼状态修补能力，并针对复杂自由开局实测加固后台更新提示词与开局前端容错。

### 新增

- **大型卡五维离线验收（`ygg-playtest`）**：
  - 新增第 5.5 层推荐验收 skill `世界树·验收`（全仓自包含作者 skill 扩展至 11 个，支持 `npx skills add groundgrounder/Yggdrasill` 独立安装），定位为大型多卷/多世界线卡打包后、交付酒馆前的只读离线试玩验收层。
  - 内置零依赖离线挂载与探针脚本 `skills/ygg-playtest/scripts/mount-card.mjs`，直接从待发布角色卡 JSON 挂载与酒馆同构的运行时（`v0.1.3+` 走 `runtime.mjs` 只读测试钩子，`v0.1.1`/`v0.1.2` 历史打包卡自动回退旧式导出），并提供起止文件哈希防篡改校验与 `--probe` 结构探针（D1 默认档案清单与 D4 停用角色组依赖停摆统计）。
  - 配套 `references/五维验收矩阵与判定口径.md`，整理默认期防剧透（D1）、高危转折点跨年不覆盖（D2）、多年自由开局经历预算淘汰（D3）、停主角依赖与幽灵引用审计（D4）、开局/状态更新对抗与拥挤在场预算（D5）的通用剧本构造法及「问题级别 × 归属三分法」裁决规范。
- **开局设定按卡保存**：
  - 在酒馆全局变量中按 `卡ID` 隔离存储命名开局预设与未提交草稿（不随卡导出，跨新聊天与刷新保留，并与后台更新设置共用串行写入队列避免并发互相覆盖）。
  - 开局弹窗顶部新增紧凑「已保存的开局设定」工具条，支持保存当前设定（留空自动建议名称、同名覆盖）、下拉载入、删除与直接恢复默认；修改后点「取消」自动暂存草稿（零聊天变量写入），重开自动恢复，提交开局成功后清空暂存并保留命名预设；载入旧预设遇到已删改的世界线、方案、地点、角色组、能力、技能或装备时宽容跳过并给出中文提示。
- **动态开局首楼状态修补**：
  - 对经过独立状态更新保存的动态开局首楼（AI 自动生成、提示扩写与玩家手写）开放每楼「重新记账」「修补」按钮与顶部「世界树：重新记账」入口（静态预设 `开场命令` 开局首楼保持不开放）。
  - 开局首楼修补与重记以封卷加初始地点为底本，支持留空增量补记失败项与带说明手动修补，自动保留前置初始地点命令与开场方式标记，并在写回后级联重放后续楼层，遇调用失败、坏 JSON 或残留局部失败时零覆写。

### 修复

- **后台更新提示词补全**：
  - 后台更新系统提示词的 `自定义装备` 节动态补充每件自定义装备的 `当前持有`（角色、状态与位置），并将自定义装备可写格式与 `"状态/位置"` 统一，补充独占自定义物品移交时同步移除原持有者的规则提示。
  - 有地点库时在状态更新 `## 可写字段` 补列 `角色.<角色组ID>.所在：设定；<地点ID>`，避免后台模型漏写离场角色位置变更。
  - 自动遍历世界与角色变量中被引用的非地点/非装备条目库（如 `势力`），在后台更新提示词新增 `## 可用引用ID` 小节，减少自由开局自创新组织写入非法映射键导致的修补重试。
- **开局前端容错加固**：
  - 修复在自建玩家「高级：YAML 源码」输入非数组/非映射错型字段（如 `稳定体貌.特征` 误写为文本）时 `openingNode` 抛出未捕获 `TypeError` 导致无法恢复编辑的问题。
  - 在协议 `seal()` 中拦截自建玩家晚于开局时间的出生年（返回 `封卷.参数` 错误，放行同日/同年 0 岁与纪元前出生年），并在 `core/router.mjs` 增加非负年龄守卫，杜绝旧存档或边缘情况向路由注入负年龄。

### 发布产物

- `sanguo-yanyi-ch01-03.json`：内置公开示例《三国演义·第一至三回》预构建角色卡（内置 `v0.1.3` 运行时，显式兼容 `v0.1.2` 与 `v0.1.1` 程序指纹，纯玩家可直接导入 SillyTavern 试玩）。
- `yggdrasill.json`：可选对话补全预设（对应仓库 `presets/yggdrasill.json`）。

## [0.1.2] - 2026-11-28

新增现有酒馆角色卡/世界书直接迁移 skill 与纪元前年份支持，优化开局表单交互与文档口径，并将仓库许可切换为 GNU AGPL-3.0 + 商业双许可。

### 新增

- **既有酒馆角色卡迁移（`世界树·迁移` / `skills/ygg-migrate/`）**：
  - 新增第 0 层前置作者 skill `世界树·迁移`（全仓作者 skill 扩展至 10 个，支持 `npx skills add groundgrounder/Yggdrasill` 自包含安装）。
  - 内置零依赖拆包脚本 `skills/ygg-migrate/scripts/unpack-card.mjs`，支持 SillyTavern PNG（V2 `tEXt` / V3 `zTXt` & `iTXt` 优先 `ccv3`）、JSON（V1/V2/V3）与独立 World Info / Lorebook JSON 多文件合并拆包，自动探测 EJS / MVU / TavernHelper / 正则 / HTML UI 等 6 项动态特征并剥离扩展脚本，产出与第 0 层通读同构的全局总账与迁移映射对账表。
- **纪年原生支持纪元前年份**：
  - `core/calendar.mjs` 支持 `{前缀}前{年}年` 与 `{前缀}前{年}年{MM}月{DD}日`（连续负整数年轴，`前001年` 紧邻 `000年` 之前，禁止 `前000年`），同步接通协议校验、路由年龄计算与负年份事件抽样下界。

### 变更

- **许可协议切换**：自 `v0.1.2` 起，本仓库许可由 Apache License 2.0 切换为 **GNU Affero General Public License v3.0（`AGPL-3.0-only`）+ 商业双许可**（见 `LICENSE`, `NOTICE` 与 `README.md`；变更提交之前的历史提交保留原 Apache-2.0 授权）。
- **开局前端必填标识**：为 6 项实际必填字段（多世界线卡的 `选择世界线`、`开局时间`、存在地点库时的 `开局地点`、扮演模式的 `扮演角色组`、提示扩写时的 `开场提示` 与手写时的 `手写开场白正文`）添加红色 `*` 标记；在自建玩家区顶部增加选填轻提示，明确档案、能力、技能与装备均可留空直接开局；添加自定义技能/装备缺少子项时给出行内提示。
- **文档口径收口**：同步更新 `README.md`、`docs/00-概述.md`、`docs/01-世界书.md`、`docs/参考/世界书.md`、`docs/参考/路由.md`、`docs/术语.md`、`docs/作者指南.md` 与 `view/README.md`。

### 修复

- **开局前端按年龄换算出生年受限于当前年份**：修复在起始年份较小的世界书（如《三国演义》`中平001年`）中无法输入大于当前年份年龄（如 20 岁 → `中平前019年`）的问题；补齐清空联动、切换开局时间自动重算年龄、晚于开局时间友好提示以及负数/小数/超位数上限的中文反馈。

### 发布产物

- `sanguo-yanyi-ch01-03.json`：内置公开示例《三国演义·第一至三回》预构建角色卡（内置 `v0.1.2` 运行时，显式兼容 `v0.1.1` 程序指纹，纯玩家可直接导入 SillyTavern 试玩）。
- `yggdrasill.json`：可选对话补全预设（对应仓库 `presets/yggdrasill.json`）。

## [0.1.1] - 2026-11-27

围绕多世界线解耦、开局自由定制、动态事件连贯性、长对话路由性能与仓库入口收口的更新，保持对 `v0.1.0` 单世界线世界书的向后兼容。

### 新增

- **多世界线支持**：
  - 新增可选 `历史/世界线/{世界线ID}.yaml` 声明、`世界线` 条件类型（支持在档案生效条件中与事件确认二选一或组合切期）以及按世界线追加的 `世界概况/世界线/{世界线ID}/*.txt`。
  - `开局方案` 支持隶属指定世界线与可选 `开局地点`；`ygg if`、`ygg preview`、`ygg context` 支持 `--世界线` 参数；抽样检查按世界线覆盖组合执行。
- **开局前端重构**：
  - 重排开局主流程为「世界线 → 预设开局（含无预设自由开局）→ 开局时间与地点 → 玩家 → 开场白 → 折叠高级选项（角色组与历史选择）」。
  - 新增四种开场白模式：预设精修、AI 自动生成、提示扩写与玩家手写；开局首楼支持方案级开场白同步、失败回滚保封面与动态开场白重刷（swipe）。
  - 卡面支持 `按方案` 差异化配置 `开场白`、`开场命令`、`可选在场` 与 `必需角色组`，并导出 SillyTavern `alternate_greetings`。
- **双模式玩家定制**：
  - 自建模式新增按世界书声明自动生成的结构化引导表单（基本档案与开局年龄换算、初始能力、可用技能、初始装备），底部保留折叠的 YAML 源码同源编辑。
  - 扮演模式按所选世界线、时间、地点与历史自动计算角色当期现状（生效档案、能力、可用技能、持有装备与默认所在），支持直接增删改能力/技能/装备并可直接恢复当前时期默认。
  - 自建与扮演双模式统一支持单个世界书技能增删（`额外技能` / `移除技能`）、`自定义技能` 与 `自定义装备`；自定义装备自动进入后台更新提示词与路由上下文，可在扮演中追踪状态、位置、移除与移交，并在玩家面板展示。
- **独占装备全局强制独占归属**：
  - `装备` 条目新增可选内建布尔字段 `唯一: true`（无需填写原主字段）；开局前端自动反查当前持有者或声明原主并提示归属变更；开局选中后强制独占归属并从其他角色剥离，局内初始化跳过、预设事件不强抢、动态事件与显式设定按移交处理。
- **动态事件召回**：
  - 独立后台更新的 `新情况` 补齐 `实际参与者`（自建模式含 `玩家`）、`结束事件串`（可提前结束进行中的事件串）与放行无字段变更的 `变化: []` 叙事记忆，使动态事件自然进入路由的共同经历与在场者经历。
- **分支专属回顾**：
  - 事件分支支持按分支覆盖 `事件概要`、`影响范围`、`公开信息` 与 `隐秘信息`，避免不同分支沿用同一套默认故事线回顾文本。
  - 路由新增在场角色独立字符预算（`在场角色`）与长对话已验前缀缓存，减少重复全链重放开销。

### 变更

- **打包入口统一至 `ygg pack`**：移除旧包装脚本 `adapter/build.mjs`（并将原 `adapter/卡面.yaml` 迁入内部夹具 `test/fixtures/雾港/卡面.yaml`），原有 `node adapter/build.mjs <项目目录> --face <卡面>` 用法统一替换为 `node cli/ygg.mjs pack <项目目录> [--face <卡面>]`。
- **清理旧实现目录**：移除无引用的 `legacy/` 目录（历史版本仍可通过 Git 追溯）。
- `开局选项.yaml` 的 `问题` 字段改为可选，省略时界面自动回退事件标题或事件 ID。
- 同步更新 9 个内置作者 skill（`skills/`）与写作规范文档，补充世界线、条目原子拆分与视角兼容口径。

### 修复

- **混合技能库检查死锁**：修复 `checker/rules/entries.mjs` 未按 `适用` 条件过滤即对全部技能强索 `等级门槛` 的 `键字段` 与 `等级字段` 导致与 `适用类型` 冲突的问题；同步避免缺必填字段时重复报出 `undefined` 门槛取值错误。
- **同年历史选择联动过滤**：修复开局前端同年先决事件与上下游联动隐藏时的探测与级联清理问题，切换世界线或改选/清空上游时自动清理失效下游覆盖。
- **状态更新稳健性**：拒绝重复确认已排除或异分支事件；自动重试遇到空变化或丢失已成功场景/写入效果时防倒退保留最优合法结果。

### 发布产物

- `sanguo-yanyi-ch01-03.json`：内置公开示例《三国演义·第一至三回》预构建角色卡（内置 `v0.1.1` 运行时，纯玩家可直接导入 SillyTavern 试玩）。
- `yggdrasill.json`：可选对话补全预设（对应仓库 `presets/yggdrasill.json`）。

## [0.1.0] - 2026-11-24

第一个公开版本，提供面向 SillyTavern（酒馆）长篇、多分支角色卡的规范体系、离线工具链、作者视图、作者 skill 与酒馆适配运行时。

### 核心能力

- **设计规范正本**：完整的第 0 至第 6 章规范正本、写作规范、作者指南、术语表与参考文档（`docs/`），配套默认声明（`defaults/设定/`）与协议文本模板（`templates/`）。
- **内核模块（`core/`, `checker/`）**：实现五层架构、三值条件求值、协议封卷与五种状态命令、场景路由、上下文预算与审计、`if` 路径推演、YAML 排版与静态/抽样整体检查。
- **命令行工具（`ygg`）**：提供 `check`, `trace`, `if`, `preview`, `context`, `tree`, `status`, `init`, `view`, `pack`, `format` 共 11 个子命令；支持 `ygg --help` / `-h`、`ygg --version` / `-v` 与全部子命令 `--help` / `-h`（退出码 `0`）。
- **本地作者视图（`ygg view`）**：仅监听 `127.0.0.1` 的网页端只读分析与局部编辑工具，支持位置参数 `<世界书目录>` 与仓库内示例自动回退系统临时审阅目录（不写入仓库），提供主树、局部关系、角色汇总、如果视图、上下文与预算预览、台词统计与事件树导出，以及事件和角色位置的图形化编辑与保存前检查。
- **AI 建卡流程（`skills/`）**：内置统筹、通读、地基、条目、骨架、档案、事件正文、打包与修订共 9 个自包含作者 skill，支持 `.agents/skills` 仓库内自动发现与 `npx skills add groundgrounder/Yggdrasill` 外部项目一句安装。
- **酒馆适配打包（`ygg pack` / `adapter/`）**：
  - 提供统一 `ygg pack` 子命令（相对 `cwd` 解析并默认读取 `<项目目录>/卡面.yaml`，同时保留 `adapter/build.mjs` 向后兼容），将世界书、内核、协议模板与卡面打包为内嵌脚本的离线 SillyTavern 角色卡 JSON，内置 `SHA-256` 世界书哈希、程序指纹与显式 `--compatible <旧程序指纹>` 兼容清单机制。
  - 提供开局前端（开局时间、方案、角色组版本、玩家模式与历史选择五类选择、实时预演与原子封卷）。
  - 支持叙事与独立后台更新分工（同一模型、另设模型与关闭后台更新三种方式）、自动防倒退定向修补与每楼手动修补（留空增量/回退与带说明重写，失败零覆写）。
  - 支持楼层归属与命令重放、切 swipe / 编辑 / 删楼传播自愈、末尾空白占位楼保护，以及世界书更新时的 A/B/C 三级兼容升级（A 级零改写放行、B 级纯增补确认升级、C 级冲突只读保护）。
  - 收敛界面权限与信息隔离：非调试模式下隐藏未发生事件 ID、原始命令 YAML 与内部协议/转换报错细节，开启调试后完整展示。
- **公开示例**：收录公版《三国演义》第一至三回公开示例（`examples/三国演义/`，含 747 个世界书文件）与可选配套预设（`presets/yggdrasill.json`；已有常用预设可直接沿用，只需主提示词不要求输出 `<命令>` 或状态块）。

### 运行环境说明

- **运行环境**：本地工具链与打包脚本需要 Node.js >= 20；角色卡扮演需要 SillyTavern 与酒馆助手（允许卡内脚本；关闭后台更新时还需允许并启用卡内局部正则）。纯玩家直接导入 GitHub Release 发布的预构建角色卡 JSON 与预设时，无需本机安装 Node.js。
- **模型应答格式现状**：部分模型端点暂不兼容 `json_schema` 结构化输出（可能返回 Bad Request），因此状态更新默认采用「提示词要求 JSON」，兼容主流 OpenAI 兼容端点；如所用端点支持，可在「世界树：设置」中切换为「结构化输出（json_schema）」。
- **当前版本边界**：跨记录格式大版本的旧存档迁移暂不在本版本范围内。
