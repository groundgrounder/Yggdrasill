// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Chinese (`zh`).
class AppLocalizationsZh extends AppLocalizations {
  AppLocalizationsZh([String locale = 'zh']) : super(locale);

  @override
  String get appTitle => 'Yggdrasill · 世界树';

  @override
  String get bootstrapSubtitle => 'v1.0.0 原生引擎底座诊断台';

  @override
  String get bootstrapEditionBadge => '底座贯通';

  @override
  String get themeSwitchToDark => '切换深炭暗色';

  @override
  String get themeSwitchToLight => '切换暖纸亮色';

  @override
  String get themeLabelLight => '暖纸亮色';

  @override
  String get themeLabelDark => '深炭暗色';

  @override
  String get themeLabelSystem => '跟随系统';

  @override
  String get engineCardTitle => '内核与运行时状态';

  @override
  String get engineCardSubtitle => '单源纯 JS 内核经 Rust QuickJS 原样加载';

  @override
  String get engineStatusReady => 'QuickJS 已就绪';

  @override
  String get engineStatusLoading => '正在唤醒 Rust 内核…';

  @override
  String get engineStatusError => '内核加载异常';

  @override
  String get engineMetricVersion => '内核版本';

  @override
  String get engineMetricRuntime => '运行时';

  @override
  String get engineMetricRuntimeValue => 'Rust · rquickjs + rustls';

  @override
  String get engineMetricBundleSize => '内嵌产物体积';

  @override
  String get engineMetricFingerprint => '纯 JS 产物指纹';

  @override
  String get engineRetryAction => '重新读取状态';

  @override
  String get selfCheckSectionTitle => '端到端链路自检';

  @override
  String get selfCheckSectionLead =>
      '点击下方按钮，将经由 Dart → Rust (FRB) → QuickJS (core/pure.mjs) 依次执行沙盒世界开局、上下文确定性构建与世界书全量检查。';

  @override
  String get selfCheckRunAction => '运行一键自检';

  @override
  String get selfCheckRunningAction => '自检执行中…';

  @override
  String get selfCheckEmptyTitle => '尚未运行端到端自检';

  @override
  String get selfCheckEmptyBody => '运行后将展示各阶段确定性耗时、世界书校验计数与上下文渲染预览。';

  @override
  String get selfCheckErrorTitle => '自检执行未通过';

  @override
  String get selfCheckSummaryPassed => '链路自检全部通过';

  @override
  String selfCheckDurationMs(int ms) {
    return '$ms ms';
  }

  @override
  String get selfCheckStepSandbox => '1. 沙盒世界开局';

  @override
  String get selfCheckStepContext => '2. 上下文确定性构建';

  @override
  String get selfCheckStepCheck => '3. 世界书规范检查';

  @override
  String selfCheckSandboxDetail(int floor, int fileCount, String currentTime) {
    return '初始楼层 #$floor · 文件 $fileCount 份 · 当前时间 $currentTime';
  }

  @override
  String selfCheckContextDetail(int charCount) {
    return '渲染 $charCount 字符 · 协议与世界状态标签齐备';
  }

  @override
  String selfCheckCheckDetail(int errorCount, int hintCount, int fileCount) {
    return '$errorCount 错误 · $hintCount 提示 · 检查 $fileCount 个文件';
  }

  @override
  String get selfCheckPreviewTitle => '上下文渲染节选';

  @override
  String get readingSampleTitle => '编辑部排版基准';

  @override
  String get readingSampleBody =>
      '长篇交互叙事应当像翻阅一本装帧克制的精印小说：纸面柔和而不刺眼，行距舒展而有呼吸感，所有世界状态的推演与核对都在幕后静默完成。';

  @override
  String get readingSampleMeta => '行高 1.75 · 纸面暖底 · 1px 细线层级 · 零厚重阴影';

  @override
  String bundleBytesFormat(String kb) {
    return '$kb KiB';
  }

  @override
  String get commonCancel => '取消';

  @override
  String get commonConfirm => '确认';

  @override
  String get commonSave => '保存';

  @override
  String get commonClose => '关闭';

  @override
  String get commonDelete => '删除';

  @override
  String get commonRetry => '重试';

  @override
  String get commonLoading => '加载中…';

  @override
  String get commonBack => '返回';

  @override
  String get commonMore => '更多';

  @override
  String get commonEmpty => '暂无内容';

  @override
  String get libraryTitle => '世界书架';

  @override
  String get librarySubtitle => '翻开一部长篇互动世界，或从一句话开始生长';

  @override
  String get libraryActionNewWorld => '一句开世界';

  @override
  String get libraryActionImport => '导入世界';

  @override
  String get libraryActionSettings => '设置';

  @override
  String get librarySourceBundled => '体验世界';

  @override
  String get librarySourceSandbox => '热生长';

  @override
  String get librarySourceCard => '导入卡';

  @override
  String get librarySourceZip => '世界包';

  @override
  String libraryFloorCount(int floor) {
    return '第 $floor 楼';
  }

  @override
  String libraryPendingGrowthBadge(int count) {
    return '$count 项待审';
  }

  @override
  String get libraryMenuExportPng => '导出 .png 成品卡';

  @override
  String get libraryMenuExportZip => '导出 .zip 世界包';

  @override
  String get libraryMenuDelete => '删除世界';

  @override
  String get libraryEmptyTitle => '书架还是空的';

  @override
  String get libraryEmptyBody =>
      '你可以一句话开启零预设热生长世界、导入现有角色卡或世界包，也可以重新装入随包体验世界《三国演义》。';

  @override
  String get libraryRestoreBundled => '装入随包《三国演义》';

  @override
  String get libraryDeleteConfirmTitle => '删除这个世界？';

  @override
  String libraryDeleteConfirmBody(String title) {
    return '将永久移除「$title」的本地世界书文件与全部游玩存档，此操作不可撤销。';
  }

  @override
  String libraryImportSuccess(String title) {
    return '已导入世界「$title」';
  }

  @override
  String libraryImportError(String detail) {
    return '导入失败：$detail';
  }

  @override
  String libraryExportSuccess(String path, String kb) {
    return '已导出至 $path（$kb KiB）';
  }

  @override
  String libraryExportError(String detail) {
    return '导出失败：$detail';
  }

  @override
  String get libraryNewDialogTitle => '一句开世界（零预设热生长）';

  @override
  String get libraryNewDialogSubtitle => '只需一句设定与主角称呼，后台记账将在游玩中自动为你生长角色、地点与事件。';

  @override
  String get libraryNewFieldTitle => '世界标题';

  @override
  String get libraryNewFieldTitleHint => '例如：潮汐灯塔镇';

  @override
  String get libraryNewFieldPremise => '一句话开场设定';

  @override
  String get libraryNewFieldPremiseHint => '例如：海雾常年不散的群岛港城，旧灯塔每逢满潮便会响起无人敲击的铜钟。';

  @override
  String get libraryNewFieldProtagonist => '主角姓名（可选）';

  @override
  String get libraryNewFieldProtagonistHint => '例如：林墨';

  @override
  String get libraryNewFieldOpening => '自定义开场白（可选，留空自动生成）';

  @override
  String get libraryNewFieldOpeningHint => '暮色降临，木栈道尽头的铜灯次第亮起……';

  @override
  String get libraryNewCreateAction => '开启旅程';

  @override
  String get libraryNewTitleRequired => '请填写世界标题或一句话设定';

  @override
  String get libraryImportDialogTitle => '选择要导入的文件';

  @override
  String get libraryImportDialogHint =>
      '支持世界树 / SillyTavern 角色卡（.png / .json）与完整世界包（.zip）';

  @override
  String get settingsTitle => '模型与阅读设置';

  @override
  String get settingsSavedToast => '设置已保存';

  @override
  String get settingsSectionPrimary => '主力模型配置';

  @override
  String get settingsSectionPrimaryLead => '填写以下 3 项即可开箱游玩；未开启独立记账时自动复用主力模型。';

  @override
  String get settingsFieldBaseUrl => 'API Base URL';

  @override
  String get settingsFieldBaseUrlHint => 'https://api.openai.com/v1';

  @override
  String get settingsFieldApiKey => 'API Key';

  @override
  String get settingsFieldApiKeyHint => '仅存于本机设置文件，绝不写入日志';

  @override
  String get settingsFieldModel => '模型名称';

  @override
  String get settingsFieldModelHint =>
      '例如：gpt-4o / deepseek-chat / gemini-2.5-pro';

  @override
  String get settingsTestConnection => '测试连接';

  @override
  String get settingsTestingConnection => '正在测试…';

  @override
  String settingsTestPassed(int ms, String preview) {
    return '连接成功（$ms ms）：$preview';
  }

  @override
  String settingsTestFailed(String detail) {
    return '连接未通过：$detail';
  }

  @override
  String get settingsSectionAdvanced => '进阶设置（双模型分离与记账格式）';

  @override
  String get settingsSectionAdvancedLead => '可选独立轻量记账模型、应答格式与采样参数';

  @override
  String get settingsSeparateBookkeeper => '开启独立记账模型分离';

  @override
  String get settingsSeparateBookkeeperDesc => '后台记账不带聊天历史，可指定更快的轻量模型降低延迟与费用';

  @override
  String get settingsBookkeeperBaseUrl => '记账模型 API Base URL';

  @override
  String get settingsBookkeeperApiKey => '记账模型 API Key';

  @override
  String get settingsBookkeeperModel => '记账模型名称';

  @override
  String get settingsResponseModeLabel => '记账应答格式';

  @override
  String get settingsResponseModePromptJson => '提示词要求 JSON（推荐，兼容性最佳）';

  @override
  String get settingsResponseModeJsonSchema => '结构化输出 json_schema';

  @override
  String get settingsTemperatureLabel => '叙事温度（Temperature）';

  @override
  String get settingsMaxTokensLabel => '最大输出长度（Max Tokens）';

  @override
  String get settingsSectionReading => '阅读外观与排版';

  @override
  String get settingsThemeModeLabel => '色彩主题';

  @override
  String settingsFontSizeLabel(String size) {
    return '正文字号：$size pt';
  }

  @override
  String settingsLineHeightLabel(String height) {
    return '行距倍数：$height';
  }

  @override
  String get settingsReadingPreviewText =>
      '秋雨落在青石巷口，灯笼的光在湿漉漉的瓦檐下微微摇晃。远处传来更鼓声，世界在无声处记下了这一刻的脚步。';

  @override
  String get settingsSectionDiagnostics => '关于与引擎诊断';

  @override
  String get settingsDiagnosticsSubtitle => '查看 QuickJS 单源内核指纹并运行端到端链路自检';

  @override
  String get settingsOpenDiagnostics => '打开诊断台';

  @override
  String get playMenuCanonize => '外部 .jsonl 对话合流';

  @override
  String get playMenuExportPng => '导出 .png 成品卡';

  @override
  String get playMenuExportZip => '导出 .zip 世界包';

  @override
  String get playMenuSaves => '存档管理';

  @override
  String get playTooltipGrowthInbox => '热生长审阅收件箱';

  @override
  String get playTooltipStateDrawer => '只读状态抽屉';

  @override
  String get playTooltipWorldViewer => '只读世界树与档案';

  @override
  String get playPlayerLabel => '你的行动';

  @override
  String get playOpeningTag => '序幕 · 开场白';

  @override
  String playFloorTag(int floor) {
    return '第 $floor 楼';
  }

  @override
  String get playStreamingStatus => '正在续写叙事…';

  @override
  String get playBookkeepingStatus => '后台记账与热生长推演中…';

  @override
  String get playStopGeneration => '停止生成';

  @override
  String get playInputHint => '写下你的言行与抉择…';

  @override
  String get playSendTooltip => '发送行动';

  @override
  String get playActionRegenerate => '重生成';

  @override
  String get playActionRollback => '回退一楼';

  @override
  String get playRollbackConfirmTitle => '回退至上一楼？';

  @override
  String playRollbackConfirmBody(int floor) {
    return '将撤回第 $floor 楼的叙事正文、世界状态变更与该楼层产生的热生长条目。';
  }

  @override
  String get playModelNotConfiguredTitle => '尚未配置模型连接';

  @override
  String get playModelNotConfiguredBody =>
      '你可以自由浏览开场白、状态抽屉与世界树；如需开始互动叙事，请先填写 API 地址、密钥与模型名称。';

  @override
  String get playGoConfigureModel => '去配置模型';

  @override
  String get playBookkeeperWarningPrefix => '叙事已保留，后台记账提示：';

  @override
  String get playSavesSheetTitle => '存档管理';

  @override
  String get playSavesCreateAction => '新建存档';

  @override
  String get playSavesCreateHint => '存档名称（例如：分支二）';

  @override
  String get playSavesActiveTag => '当前';

  @override
  String get growthSheetTitle => '热生长收件箱';

  @override
  String get growthSheetSubtitle => '审阅后台记账自动生长的新人物、地点、事件与状态变更，不打断阅读流。';

  @override
  String get growthSheetEmpty => '当前没有热生长记录。开启互动后，新出场人物与地点会自动汇总于此。';

  @override
  String growthPendingCountLabel(int count) {
    return '待审阅 $count 项';
  }

  @override
  String get growthKindRole => '新人物';

  @override
  String get growthKindLocation => '新地点';

  @override
  String get growthKindFaction => '新势力';

  @override
  String get growthKindEquipment => '新装备';

  @override
  String get growthKindEvent => '新事件';

  @override
  String get growthKindStateChange => '状态变更';

  @override
  String get growthStatusPending => '待审阅';

  @override
  String get growthStatusAccepted => '已接受';

  @override
  String get growthStatusEdited => '已轻改';

  @override
  String get growthStatusDiscarded => '已丢弃';

  @override
  String get growthActionAccept => '接受';

  @override
  String get growthActionEdit => '轻改';

  @override
  String get growthActionDiscard => '丢弃';

  @override
  String get growthEditDialogTitle => '轻改条目';

  @override
  String get growthEditFieldTitle => '名称 / 标题';

  @override
  String get growthEditFieldSummary => '简述 / 数值内容';

  @override
  String get growthActionAppliedToast => '已更新世界书与状态';

  @override
  String get stateDrawerTitle => '当前世界状态';

  @override
  String get stateDrawerReadonlyBadge => '只读';

  @override
  String get stateSectionAnchor => '时空锚点';

  @override
  String get stateLabelWorldline => '世界线';

  @override
  String get stateLabelWorldlineDefault => '主世界线';

  @override
  String get stateLabelTime => '当前时间';

  @override
  String get stateLabelLocation => '当前位置';

  @override
  String get stateSectionPresent => '在场与已出场人物';

  @override
  String get statePresentTag => '在场';

  @override
  String get stateAppearedTag => '已出场';

  @override
  String get statePlayerTag => '玩家';

  @override
  String get stateSectionVariables => '本局变量与剧情标记';

  @override
  String get stateSectionHooks => '活跃动态伏笔';

  @override
  String get stateSectionReceipts => '近期事件回执';

  @override
  String get viewerTitle => '世界树与档案';

  @override
  String get viewerReadonlyBadge => '只读';

  @override
  String get viewerTabTree => '事件树';

  @override
  String get viewerTabCharacters => '角色档案';

  @override
  String get viewerTabWorld => '世界设定';

  @override
  String get viewerAllWorldlines => '全部世界线';

  @override
  String get viewerResetZoom => '重置缩放';

  @override
  String get viewerLegendCurrent => '当前锚点';

  @override
  String get viewerLegendOccurred => '已发生';

  @override
  String get viewerLegendUpcoming => '未发生';

  @override
  String get viewerLegendDynamic => '动态事件';

  @override
  String get viewerEventTime => '时间';

  @override
  String get viewerEventBranch => '分支';

  @override
  String get viewerEventParticipants => '参与角色';

  @override
  String get viewerEventLocations => '关联地点';

  @override
  String get viewerEventPreconditions => '前置事件';

  @override
  String get viewerEventSummary => '事件概要';

  @override
  String get viewerSearchHint => '按名称、别名或关键词筛选…';

  @override
  String get viewerEmptyTree => '当前世界尚无事件节点，随着游玩推进将自动生长。';

  @override
  String get viewerEmptyCharacters => '未找到匹配的角色档案。';

  @override
  String get viewerEmptySettings => '未找到匹配的世界设定条目。';

  @override
  String get viewerSectionLocations => '地点库';

  @override
  String get viewerSectionFactions => '势力库';

  @override
  String get viewerSectionEquipments => '装备库';

  @override
  String get viewerSectionOverview => '世界概况与准则';

  @override
  String get viewerProfileBasicInfo => '基本信息';

  @override
  String get viewerProfileImpression => '角色印象';

  @override
  String get viewerProfileActiveTag => '当前分期';

  @override
  String viewerParentLocation(String parent) {
    return '上级：$parent';
  }

  @override
  String get canonizeDialogTitle => '外部 .jsonl 对话合流';

  @override
  String get canonizeDialogSubtitle => '提取外部聊天记录中的剧情进展，以续章开局方案无损合流至当前世界书。';

  @override
  String get canonizePickFileAction => '选择 .jsonl 文件';

  @override
  String get canonizePlanIdLabel => '续章方案名称（可选）';

  @override
  String get canonizePlanIdHint => '留空自动按时间命名';

  @override
  String canonizePreviewSummary(int floors, int yggFloors, int turns) {
    return '共提取 $floors 楼（含世界树快照 $yggFloors 楼）· 有效对话 $turns 条';
  }

  @override
  String canonizePatchedFilesTitle(int count) {
    return '待写入的世界书补丁（$count 份）';
  }

  @override
  String get canonizeApplyAction => '确认合流写入';

  @override
  String canonizeAppliedSuccess(String planId) {
    return '对话合流已完成，新开局方案：$planId';
  }

  @override
  String get libraryMenuEnterNovel => '进入写作';

  @override
  String libraryNovelChapterBadge(int count) {
    return '$count 章';
  }

  @override
  String get worldModePlay => '游玩';

  @override
  String get worldModeNovel => '写作';

  @override
  String get novelTitleFallback => '小说写作';

  @override
  String get novelDrawerTooltip => '章节目录与番外';

  @override
  String get novelModeEdit => '编辑';

  @override
  String get novelModePreview => '阅读';

  @override
  String get novelEmptyTitle => '开启你的世界书小说';

  @override
  String get novelEmptyBody => '全部稿件独立存放在世界目录的「小说/」中，严格零污染世界书校验与成品角色卡导出。';

  @override
  String get novelCreateFirstChapter => '新建第一章';

  @override
  String get novelChapterTitleHint => '输入章节标题…';

  @override
  String get novelBodyHint => '在此专注写作…支持 Markdown 段落、二级标题与引用块。';

  @override
  String novelWordCount(int count) {
    return '$count 字';
  }

  @override
  String get novelStatusDraft => '草稿';

  @override
  String get novelStatusPolishing => '润色中';

  @override
  String get novelStatusFinal => '定稿';

  @override
  String get novelSaveStatusSaved => '已自动保存';

  @override
  String get novelSaveStatusSaving => '保存中…';

  @override
  String get novelAnchorEditTooltip => '配置世界线、时间锚点与 POV 视点';

  @override
  String get novelAnchorOmniscient => '全知视角';

  @override
  String novelAnchorPovLabel(String name) {
    return 'POV：$name';
  }

  @override
  String get novelAnchorMainBranch => '主线';

  @override
  String get novelAnchorTimeUnset => '未设时间锚点';

  @override
  String novelSourceFloorTag(int from, int to) {
    return '改编自第 $from–$to 楼';
  }

  @override
  String get novelToolPovContinue => 'POV 续写';

  @override
  String get novelToolConsistency => '防吃书';

  @override
  String get novelToolWorldRef => '世界参考';

  @override
  String get novelToolExport => '导出';

  @override
  String novelStreamingBannerTitle(int count) {
    return 'POV 零剧透续写草稿（已屏蔽 $count 项未来事件）';
  }

  @override
  String get novelStreamingRunning => '正在按视点约束续写…';

  @override
  String get novelStreamingAccept => '追加到正文';

  @override
  String get novelStreamingDiscard => '丢弃';

  @override
  String get novelStreamingStop => '停止';

  @override
  String get novelStreamingAppendedToast => '已将续写草稿追加至正文';

  @override
  String get novelContinueInstructionHint => '可选：补充本次续写走向或氛围提示…';

  @override
  String get novelModelNotConfiguredBody =>
      '你可随时写作、配置锚点与运行确定性防吃书快检；如需使用 POV 流式续写、AI 深度校对或游玩记录润色改编，请先配置模型连接。';

  @override
  String get novelDrawerHeaderBookMeta => '书目设置';

  @override
  String get novelDrawerAdaptFromPlay => '从游玩记录改编成章';

  @override
  String get novelDrawerMainSection => '主线章节';

  @override
  String get novelDrawerWhatIfSection => 'What-If 平行番外';

  @override
  String get novelDrawerNewChapter => '新建章';

  @override
  String get novelDrawerNewBranch => '新建番外';

  @override
  String get novelDrawerEmptyBranch => '暂无章节，点击右上角新建';

  @override
  String get novelDrawerEmptyWhatIf => '创建平行分支番外，基于不同历史抉择推演另一条故事线。';

  @override
  String get novelMenuRename => '重命名';

  @override
  String get novelMenuMoveUp => '上移';

  @override
  String get novelMenuMoveDown => '下移';

  @override
  String get novelMenuDelete => '删除';

  @override
  String get novelDialogNewChapterTitle => '新建章节';

  @override
  String get novelDialogRenameChapterTitle => '重命名章节';

  @override
  String get novelDialogChapterTitleLabel => '章节标题';

  @override
  String get novelDialogChapterTitleHint => '例如：第一章 · 涿县榜文';

  @override
  String get novelDialogDeleteChapterTitle => '删除章节？';

  @override
  String novelDialogDeleteChapterBody(String title) {
    return '将从「小说/」永久移除《$title》及其正文文件，不影响世界书本体。';
  }

  @override
  String get novelDialogNewBranchTitle => '新建 What-If 平行番外';

  @override
  String get novelDialogEditBranchTitle => '编辑 What-If 番外';

  @override
  String get novelDialogBranchTitleLabel => '番外标题';

  @override
  String get novelDialogBranchTitleHint => '例如：假如桃园未结义';

  @override
  String get novelDialogBranchPremiseLabel => '假设前提与分歧说明';

  @override
  String get novelDialogBranchPremiseHint => '描述该平行分支与主线的关键转折…';

  @override
  String get novelDialogBranchBaseTimeLabel => '派生基准时间';

  @override
  String get novelDialogBranchExcludeEventsLabel => '设为「未发生」的历史事件（可选）';

  @override
  String get novelDialogDeleteBranchTitle => '删除番外分支？';

  @override
  String novelDialogDeleteBranchBody(String title) {
    return '将删除番外分支「$title」及其下属全部章节。';
  }

  @override
  String get novelDialogBookMetaTitle => '书目与默认文风';

  @override
  String get novelDialogBookTitleLabel => '书名';

  @override
  String get novelDialogAuthorNoteLabel => '作者注（导出成书时附于卷首）';

  @override
  String get novelDialogDefaultStyleLabel => '默认写作风格指引';

  @override
  String get novelAnchorSheetTitle => '章节锚点与场景大纲';

  @override
  String get novelAnchorFieldWorldline => '绑定世界线';

  @override
  String get novelAnchorFieldTime => '时间锚点';

  @override
  String get novelAnchorFieldEvent => '关联锚点事件（可选）';

  @override
  String get novelAnchorFieldPov => '叙事 POV 视点';

  @override
  String get novelAnchorFieldTargetEvent => '目标铺垫事件（可选）';

  @override
  String get novelAnchorFieldOutline => '本章场景大纲';

  @override
  String get novelAnchorFieldOutlineHint => '简述本章起承转合、出场人物与核心冲突…';

  @override
  String get novelAnchorOptionNone => '不限定';

  @override
  String get novelAnchorSaveAction => '保存锚点配置';

  @override
  String get novelAnchorSavedToast => '已更新章节锚点与大纲';

  @override
  String get novelCheckSheetTitle => '防吃书校对';

  @override
  String get novelCheckDeterministicHeader => '确定性规则快检（零延迟）';

  @override
  String novelCheckStatsSummary(int events, int characters) {
    return '已扫描 $events 项未来事件与 $characters 组角色档案';
  }

  @override
  String get novelCheckAllClearTitle => '确定性规则快检全部通过';

  @override
  String get novelCheckAllClearBody => '当前正文未命中未来事件剧透、超前纪年日期或角色状态硬冲突。';

  @override
  String get novelCheckDeepHeader => 'AI 深度语义校对';

  @override
  String get novelCheckRunDeepAction => '运行 AI 深度校对';

  @override
  String get novelCheckDeepRunning => '正在调用后台模型深度核对…';

  @override
  String get novelCheckDeepEmpty => 'AI 深度校对未发现明显的口吻走样或视点越界问题。';

  @override
  String get novelCheckEvidenceLabel => '世界书依据';

  @override
  String get novelCheckSuggestionLabel => '修改建议';

  @override
  String get novelCheckSeverityError => '硬冲突';

  @override
  String get novelCheckSeverityWarning => '提示';

  @override
  String get novelCheckSeverityInfo => '建议';

  @override
  String get novelWorldRefTitle => '世界参考（只读）';

  @override
  String novelWorldRefZeroSpoilerBadge(int count) {
    return '已屏蔽 $count 项未来事件';
  }

  @override
  String get novelWorldRefCharactersTitle => '当前视点可见人物';

  @override
  String get novelWorldRefEventsTitle => '锚点前已发生事件';

  @override
  String get novelWorldRefPovTag => '当前 POV';

  @override
  String get novelWorldRefParticipatedTag => '视点亲历';

  @override
  String get novelWorldRefEmptyEvents => '截至当前锚点，尚无已封卷的历史事件。';

  @override
  String get novelWorldRefEmptyChars => '当前视点下暂无可见角色档案。';

  @override
  String get novelAdaptTitle => '从游玩记录改编成章';

  @override
  String get novelAdaptSubtitle => '选取游玩存档与楼层区间，由内核自动规划分章草案并流式润色为小说正文。';

  @override
  String get novelAdaptSaveLabel => '来源游玩存档';

  @override
  String get novelAdaptFromFloor => '起始楼层';

  @override
  String get novelAdaptToFloor => '结束楼层';

  @override
  String get novelAdaptStyleLabel => '改编文风偏好';

  @override
  String get novelAdaptStyleHint => '例如：克制细腻、古风白话、紧凑悬疑';

  @override
  String get novelAdaptPreviewPlanAction => '生成分章草案';

  @override
  String get novelAdaptPlanSectionTitle => '推荐分章草案（点选待润色区段）';

  @override
  String novelAdaptSectionFloorSpan(int from, int to, int count) {
    return '第 $from–$to 楼 · 共 $count 楼';
  }

  @override
  String get novelAdaptGenerateAction => '流式润色并入库新章';

  @override
  String get novelAdaptGenerating => '正在流式润色改编…';

  @override
  String novelAdaptCreatedToast(String title) {
    return '已将改编成稿入库为新章：《$title》';
  }

  @override
  String get novelExportDialogTitle => '导出成书';

  @override
  String get novelExportScopeLabel => '导出范围';

  @override
  String get novelExportScopeMain => '主线全书';

  @override
  String get novelExportScopeAll => '全书（含番外）';

  @override
  String get novelExportScopeCurrentChapter => '仅当前章';

  @override
  String novelExportScopeBranch(String title) {
    return '番外：$title';
  }

  @override
  String get novelExportFormatLabel => '导出格式';

  @override
  String get novelExportFormatMd => 'Markdown（.md）';

  @override
  String get novelExportFormatEpub => '标准电子书（EPUB 3）';

  @override
  String get novelExportFormatTxt => '纯文本（.txt）';

  @override
  String get novelExportAction => '导出成稿';

  @override
  String novelExportSuccess(int chapters, String kb, String path) {
    return '已导出 $chapters 章（$kb KB）至 $path';
  }

  @override
  String get libraryDesktopIdeSectionTitle => '桌面创作工作台';

  @override
  String get libraryDesktopIdeSectionLead =>
      '直接打开或新建本地世界书项目目录，与 CLI、Git 及外部工具实时互通';

  @override
  String get libraryActionOpenLocalProject => '打开本地项目';

  @override
  String get libraryActionNewLocalProject => '新建本地项目';

  @override
  String get libraryRecentLocalProjectsTitle => '最近打开的本地项目';

  @override
  String libraryRecentLocalFileCount(int count) {
    return '$count 个文件';
  }

  @override
  String get libraryMenuOpenInIde => '在 IDE 中打开';

  @override
  String get libraryNewLocalDialogTitle => '新建本地世界书项目';

  @override
  String get libraryNewLocalDirLabel => '目标项目目录路径';

  @override
  String get libraryNewLocalDirHint => '选择空目录或输入新建文件夹路径';

  @override
  String get libraryNewLocalPickDir => '选择目录';

  @override
  String get libraryNewLocalTitleLabel => '项目名称';

  @override
  String get libraryNewLocalTitleHint => '例如：青岚纪事';

  @override
  String get libraryNewLocalCreateAction => '初始化并进入 IDE';

  @override
  String get libraryOpenLocalDialogTitle => '选择世界书项目目录';

  @override
  String get ideBackToLibrary => '返回世界书架';

  @override
  String get ideToggleExplorer => '折叠或展开资源管理器';

  @override
  String get ideToggleBottomPanel => '折叠或展开底部面板';

  @override
  String get ideSearchBoxPlaceholder => '跳转文件、实体或命令…';

  @override
  String get ideSearchShortcutHint => 'Ctrl+P';

  @override
  String ideStatusCapsule(int errors, int hints) {
    return '$errors 错误 · $hints 提示';
  }

  @override
  String ideStatusClean(int hints) {
    return '0 错误 · $hints 提示';
  }

  @override
  String get ideToolsMenuTooltip => '规范工具与打包';

  @override
  String get ideToolInspectNow => '重新全量检查';

  @override
  String get ideToolNewEntity => '新建规范实体…';

  @override
  String get ideToolFormatPreview => '全库格式化预览';

  @override
  String get ideToolMigratePreview => '档案分层迁移预览';

  @override
  String get ideToolImportCard => '导入旧卡至当前目录…';

  @override
  String get ideToolExportPng => '导出 .png 成品卡';

  @override
  String get ideToolExportZip => '导出 .zip 世界包';

  @override
  String get ideReserved4bTooltip => '可视化画布与内置终端预留区';

  @override
  String ideUnsavedCountBadge(int count) {
    return '$count 项未保存';
  }

  @override
  String get ideExplorerTitle => '资源管理器';

  @override
  String get ideExplorerFilterHint => '筛选文件路径…';

  @override
  String get ideExplorerNewEntityTooltip => '新建规范实体';

  @override
  String get ideExplorerRefreshTooltip => '重新扫描磁盘';

  @override
  String get ideExplorerSectionWorldbook => '世界书';

  @override
  String get ideExplorerSectionFace => '卡面配置';

  @override
  String get ideExplorerSectionAppearance => '外观主题';

  @override
  String get ideExplorerSectionNovel => '小说稿件';

  @override
  String get ideExplorerSectionConfig => '运行配置';

  @override
  String get ideExplorerEmptyFilter => '未找到匹配的文件';

  @override
  String get ideExplorerMenuNewHere => '新建规范实体';

  @override
  String get ideExplorerMenuRename => '重命名';

  @override
  String get ideExplorerMenuDelete => '删除文件';

  @override
  String get ideExplorerMenuDiff => '查看改动 Diff';

  @override
  String get ideEmptyStageTitle => '从左侧打开文件，或按 ⌘P / Ctrl+P 语义跳转';

  @override
  String get ideEmptyStageBody =>
      '纯 Dart 原生 Yggdrasill YAML 编辑器，支持温润语法高亮、块折叠、实体引用自动补全、F12 跳转定义、结构化表单双切与实时规范诊断。';

  @override
  String get ideViewYaml => 'YAML 源码';

  @override
  String get ideViewForm => '结构化表单';

  @override
  String get ideViewDiff => 'Diff 对比';

  @override
  String get ideActionSoftWrap => '软换行';

  @override
  String get ideActionFormatFile => '格式化';

  @override
  String get ideActionSave => '保存';

  @override
  String get ideActionSaved => '已保存';

  @override
  String get ideActionAutocomplete => '引用补全';

  @override
  String get ideActionGotoDef => '跳转定义';

  @override
  String get ideExternalChangeBanner => '磁盘文件已被外部工具更新';

  @override
  String get ideExternalReload => '重新加载';

  @override
  String get ideExternalKeep => '保留当前编辑';

  @override
  String get ideExternalViewDiff => '查看 Diff';

  @override
  String ideFoldLinesIndicator(int count) {
    return '已折叠 $count 行';
  }

  @override
  String get ideAutocompleteTitle => '实体引用补全';

  @override
  String get ideAutocompleteEmpty => '暂无匹配实体';

  @override
  String ideGotoDefNotFound(String token) {
    return '未在符号表中找到「$token」的定义';
  }

  @override
  String ideFormExtraFieldsNotice(int count) {
    return '已无损保留 $count 项扩展字段及文档头部注释，修改并回写 YAML 绝不丢失。';
  }

  @override
  String get ideFormUnsupportedTitle => '当前文件暂无法切换结构化表单';

  @override
  String get ideFormBackToYaml => '返回 YAML 源码修复';

  @override
  String get ideFormAddItem => '添加';

  @override
  String get ideFormPickRef => '选取实体';

  @override
  String get ideFormListItemHint => '输入新条目后按回车添加…';

  @override
  String get ideFormYamlBlockHint => '结构化 YAML 子块（保持标准 2 空格缩进）';

  @override
  String get ideDiffTitleDiskVsBuffer => '磁盘原稿 vs 当前编辑缓冲';

  @override
  String ideDiffTitleToolPreview(String tool, String path) {
    return '$tool 变更预览：$path';
  }

  @override
  String get ideDiffLeftDisk => '磁盘原稿';

  @override
  String get ideDiffRightBuffer => '当前缓冲';

  @override
  String get ideDiffLeftBefore => '变更前';

  @override
  String get ideDiffRightAfter => '预览结果';

  @override
  String get ideDiffNoChanges => '两份文本完全一致，暂无差异。';

  @override
  String get ideDiffApplyChanges => '应用变更';

  @override
  String get ideDiffDiscardChanges => '放弃未保存改动';

  @override
  String ideDiffStats(int added, int removed) {
    return '+$added / -$removed';
  }

  @override
  String get ideTabDiagnostics => '诊断';

  @override
  String get ideTabToolOutput => '工具输出';

  @override
  String get ideDiagFilterAll => '全部';

  @override
  String get ideDiagFilterError => '错误';

  @override
  String get ideDiagFilterWarning => '警告';

  @override
  String get ideDiagFilterHint => '提示';

  @override
  String get ideDiagGroupByFile => '按文件';

  @override
  String get ideDiagGroupBySeverity => '按级别';

  @override
  String get ideDiagSearchHint => '筛选规则码或说明…';

  @override
  String get ideDiagEmpty => '当前筛选条件下零诊断，世界书规范状态良好。';

  @override
  String get ideDiagSendToTerminal => '发往终端';

  @override
  String get ideToolOutputEmpty => '尚未运行全库格式化或档案迁移任务，可从右上角「规范工具」发起预览。';

  @override
  String get ideToolFormatName => '全库规范格式化';

  @override
  String get ideToolMigrateName => '角色档案分层迁移';

  @override
  String ideToolSummaryLine(int scanned, int changed, int errors) {
    return '扫描 $scanned 项 · 变更 $changed 个文件 · 异常 $errors 项';
  }

  @override
  String get ideToolApplyAll => '一键应用全部变更';

  @override
  String get ideToolAppliedBadge => '已应用落盘';

  @override
  String get ideToolClear => '清空';

  @override
  String get ideToolActionCreate => '新增';

  @override
  String get ideToolActionUpdate => '改写';

  @override
  String get ideToolActionDelete => '删除';

  @override
  String get idePaletteSearchHint => '输入文件名、实体名称或 > 命令…';

  @override
  String get idePaletteEmpty => '未找到匹配的文件、实体或命令';

  @override
  String get idePaletteKindFile => '文件';

  @override
  String get idePaletteKindCommand => '命令';

  @override
  String get idePaletteHintKeys => '↑↓ 导航 · Enter 跳转 · Esc 关闭';

  @override
  String get ideNewEntityDialogTitle => '新建规范实体';

  @override
  String get ideNewEntityKindLabel => '实体类型';

  @override
  String get ideNewEntityIdLabel => '实体 ID / 标识';

  @override
  String get ideNewEntityIdHint => '例如：青岚渡、苏青、春雨初至';

  @override
  String get ideNewEntityNameLabel => '展示名称（可选）';

  @override
  String get ideNewEntityLibraryLabel => '所属条目库';

  @override
  String get ideNewEntityGroupLabel => '所属角色组 ID';

  @override
  String get ideNewEntityCreateAction => '创建并打开';

  @override
  String get ideEntityKindEvent => '事件';

  @override
  String get ideEntityKindChain => '事件串';

  @override
  String get ideEntityKindGroup => '角色组';

  @override
  String get ideEntityKindProfile => '角色分期档案';

  @override
  String get ideEntityKindEntry => '条目';

  @override
  String get ideEntityKindWorldline => '世界线';

  @override
  String get ideEntityKindOpeningPlan => '开局方案';

  @override
  String get ideEntityKindFace => '卡面配置';

  @override
  String get ideRenameDialogTitle => '重命名文件';

  @override
  String get ideRenamePathLabel => '新相对路径';

  @override
  String get ideDeleteDialogTitle => '删除受管文件？';

  @override
  String ideDeleteDialogBody(String path) {
    return '将从本地项目目录永久移除「$path」，此操作不可撤销。';
  }

  @override
  String ideToastSaved(String path) {
    return '已保存 $path';
  }

  @override
  String ideToastCreated(String path) {
    return '已创建规范实体：$path';
  }

  @override
  String get ideToastFormattedFile => '已按规范格式化当前文件';

  @override
  String ideToastBatchApplied(int count) {
    return '已原子落盘 $count 项变更并重新检查';
  }

  @override
  String ideToastImportedCard(int count) {
    return '已拆包旧卡至当前目录（共 $count 个文件）';
  }

  @override
  String ideToastExported(String path, String kb) {
    return '已导出至 $path（$kb KiB）';
  }

  @override
  String ideToastOperationError(String detail) {
    return '操作失败：$detail';
  }

  @override
  String get ideSearchShortcutHintMac => '⌘P';

  @override
  String get ideModeCreate => '创作';

  @override
  String get ideModeVisuals => '可视化';

  @override
  String get ideModePlay => '游玩';

  @override
  String get ideModeWrite => '写作';

  @override
  String get ideToggleRightDock => '折叠或展开右侧停靠栏';

  @override
  String get ideRightDockVisuals => '可视化侧览';

  @override
  String get ideRightDockTerminal => '终端侧栏';

  @override
  String get ideVisWorldTree => '世界主树';

  @override
  String get ideVisRelationGraph => '关系图';

  @override
  String get ideVisCharacterProfiles => '角色分期档案';

  @override
  String get ideVisWhatIf => 'What-If 推演';

  @override
  String get ideVisContextPreview => '上下文路由预览';

  @override
  String get ideVisRefresh => '刷新视图';

  @override
  String get ideVisOpenSource => '打开源码';

  @override
  String get ideVisLoading => '正在构建世界书可视化数据…';

  @override
  String get ideVisEmpty => '当前世界书暂无可展示的数据';

  @override
  String get ideVisAllWorldlines => '全部世界线';

  @override
  String get ideVisSearchEventsHint => '搜索事件标题、ID 或参与者…';

  @override
  String get ideVisZoomFitAll => '全览适配';

  @override
  String get ideVisDensityAuto => '自动密度';

  @override
  String get ideVisDensityMicro => '极简点';

  @override
  String get ideVisDensityCompact => '紧凑块';

  @override
  String get ideVisDensityStandard => '标准';

  @override
  String get ideVisDensityDetail => '详情卡';

  @override
  String ideVisTreeStats(int nodes, int edges, int zoom) {
    return '$nodes 节点 · $edges 因果边 · 缩放 $zoom%';
  }

  @override
  String get ideVisNodeTimeRange => '触发时间窗口';

  @override
  String get ideVisNodeChain => '所属事件串';

  @override
  String get ideVisNodeSummary => '事件概要';

  @override
  String ideVisNodeBranches(int count) {
    return '事件分支（$count）';
  }

  @override
  String get ideVisNodeParticipants => '核心参与者';

  @override
  String get ideVisNodeLocations => '发生地点';

  @override
  String get ideVisNodeUnreachable => '按乐观假设不可达';

  @override
  String get ideVisNodeDefaultBranch => '默认';

  @override
  String get ideVisSelectNodePrompt => '点击画布中的任意节点查看详情与源码位置';

  @override
  String get ideVisRelSearchHint => '搜索角色、势力、事件或地点…';

  @override
  String get ideVisRelFilterAll => '全部关系';

  @override
  String get ideVisRelFilterCharacter => '角色关系';

  @override
  String get ideVisRelFilterCoOccur => '同场共现';

  @override
  String get ideVisRelFilterEvent => '事件参与';

  @override
  String get ideVisRelFilterAffiliation => '势力与地点';

  @override
  String get ideVisRelTypeGroup => '角色组';

  @override
  String get ideVisRelTypeFaction => '势力';

  @override
  String get ideVisRelTypeEvent => '核心事件';

  @override
  String get ideVisRelTypeLocation => '地点';

  @override
  String ideVisRelFocusHint(String name, int count) {
    return '聚焦：$name（$count 条一跳邻接）';
  }

  @override
  String get ideVisRelClearFocus => '取消聚焦';

  @override
  String get ideVisRelNeighborsTitle => '关联边清单';

  @override
  String get ideVisCharSearchHint => '搜索角色组名称、别名或分类…';

  @override
  String ideVisCharPeriodCount(int count) {
    return '$count 个分期';
  }

  @override
  String get ideVisCharGroupBasicTitle => '组级基本信息（全分期继承基线）';

  @override
  String get ideVisCharVersionsTitle => '角色版本';

  @override
  String get ideVisCharTimelineTitle => '分期档案时间轴';

  @override
  String get ideVisCharDefaultBadge => '默认分期';

  @override
  String get ideVisCharOverrideBadge => '分期覆写';

  @override
  String get ideVisCharConditionLabel => '适用条件';

  @override
  String get ideVisCharEffectiveFieldsTitle => '合并后有效档案字段';

  @override
  String get ideVisCharDeltaTitle => '相对前期增量变化';

  @override
  String get ideVisCharDeltaEmpty => '相对前期无字段变化';

  @override
  String get ideVisCharDeltaAdded => '新增';

  @override
  String get ideVisCharDeltaChanged => '变更';

  @override
  String get ideVisCharDeltaRemoved => '移除';

  @override
  String get ideVisCharAbilitiesTitle => '能力继承清单';

  @override
  String get ideVisCharImpressionTitle => '角色印象锚点';

  @override
  String get ideVisWhatIfControlTitle => '推演参数配置';

  @override
  String get ideVisWhatIfWorldline => '世界线';

  @override
  String get ideVisWhatIfPlan => '开局方案';

  @override
  String get ideVisWhatIfPlanDefault => '默认（不指定方案）';

  @override
  String get ideVisWhatIfExcluded => '排除事件（设为未发生）';

  @override
  String get ideVisWhatIfBranches => '指定分支覆写';

  @override
  String get ideVisWhatIfBranchAdd => '添加分支覆写';

  @override
  String get ideVisWhatIfDisabledGroups => '停用角色组';

  @override
  String get ideVisWhatIfRun => '运行推演';

  @override
  String get ideVisWhatIfReset => '重置参数';

  @override
  String ideVisWhatIfAxisEnd(String end) {
    return '时间轴封卷终点：$end';
  }

  @override
  String ideVisWhatIfStatRemoved(int count) {
    return '未发生 $count';
  }

  @override
  String ideVisWhatIfStatAdded(int count) {
    return '新发生 $count';
  }

  @override
  String ideVisWhatIfStatBranch(int count) {
    return '分支改道 $count';
  }

  @override
  String ideVisWhatIfStatStopped(int count) {
    return '停滞串 $count';
  }

  @override
  String ideVisWhatIfStatChars(int count) {
    return '受影响角色 $count';
  }

  @override
  String get ideVisWhatIfNoDiff => '当前推演与默认时间轴完全一致，请尝试排除事件、改选分支或停用角色组后再次运行。';

  @override
  String get ideVisWhatIfSectionRemoved => '默认发生 · 推演未发生';

  @override
  String get ideVisWhatIfSectionAdded => '推演新发生事件';

  @override
  String get ideVisWhatIfSectionBranch => '事件分支改变';

  @override
  String get ideVisWhatIfSectionStopped => '停滞的事件串';

  @override
  String get ideVisWhatIfSectionChars => '受影响角色';

  @override
  String get ideVisWhatIfSectionAnomalies => '推演异常诊断';

  @override
  String get ideVisCtxControlTitle => '路由模拟参数';

  @override
  String get ideVisCtxTimeAnchor => '时间锚点（留空取默认）';

  @override
  String get ideVisCtxTimeHint => '例如：汉末0184年02月01日';

  @override
  String get ideVisCtxLocation => '当前地标';

  @override
  String get ideVisCtxLocationAuto => '自动（默认开局地点）';

  @override
  String get ideVisCtxPresentGroups => '在场角色组';

  @override
  String get ideVisCtxInputLabel => '模拟玩家输入文本';

  @override
  String get ideVisCtxInputHint => '输入一段对话或行动以触发关键词与实体提及路由…';

  @override
  String get ideVisCtxBookkeeping => '叠加后台记账指令块';

  @override
  String get ideVisCtxRun => '实时路由预览';

  @override
  String ideVisCtxTotalChars(int count) {
    return '总渲染字符：$count';
  }

  @override
  String get ideVisCtxSectionsTitle => '各 <标签> 块字符占比';

  @override
  String get ideVisCtxHitsTitle => '命中事件、角色与条目明细';

  @override
  String get ideVisCtxHitExperienced => '已发生经历';

  @override
  String get ideVisCtxHitCandidates => '候选事件';

  @override
  String get ideVisCtxHitCharacters => '在场角色';

  @override
  String get ideVisCtxHitEntries => '命中条目';

  @override
  String get ideVisCtxRenderedTitle => '完整渲染上下文正文';

  @override
  String get ideVisCtxCopy => '复制正文';

  @override
  String get ideVisCtxCopiedToast => '已复制完整渲染上下文至剪贴板';

  @override
  String get ideTabTerminal => '终端';

  @override
  String get ideTerminalNew => '新建终端';

  @override
  String get ideTerminalClose => '关闭终端';

  @override
  String get ideTerminalDockToRight => '停靠至右侧栏';

  @override
  String get ideTerminalDockToBottom => '停靠至底区';

  @override
  String get ideTerminalEmpty => '尚未启动内置终端，点击「新建终端」在项目根目录开启 Shell 会话。';

  @override
  String get ideTerminalRunning => '运行中';

  @override
  String ideTerminalExited(int code) {
    return '已退出（$code）';
  }

  @override
  String ideTerminalSessionTitle(int index) {
    return '终端 $index';
  }

  @override
  String ideTerminalSentDiagToast(String rule) {
    return '已将诊断发送至内置终端：$rule';
  }

  @override
  String get idePlayHotReload => '热重载最新世界书';

  @override
  String idePlayReloadedToast(int count) {
    return '已热重载最新磁盘世界书（$count 份文件）';
  }

  @override
  String get idePlayBackToSource => '返回源码编辑';

  @override
  String get idePlayLocalBanner => '本地项目隔离试玩 · 存档存于应用数据目录，不污染本地世界书';

  @override
  String get ideWriteLocalBanner => '直连本地项目 小说/ 目录 · 与 世界书/ 严格隔离';

  @override
  String get ideLocalModePreparing => '正在加载本地项目三态工作区…';

  @override
  String get ideCmdOpenWorldTree => '打开可视化：世界主树全景';

  @override
  String get ideCmdOpenRelationGraph => '打开可视化：关系图画布';

  @override
  String get ideCmdOpenCharacterProfiles => '打开可视化：角色分期档案';

  @override
  String get ideCmdOpenWhatIf => '打开可视化：What-If 多世界线推演';

  @override
  String get ideCmdOpenContextPreview => '打开可视化：动态上下文路由预览';

  @override
  String get ideCmdNewTerminal => '终端：新建内置终端会话';

  @override
  String get ideCmdToggleTerminalDock => '终端：切换底区 / 右区停靠';

  @override
  String get ideCmdSwitchPlay => '切换模式：桌面试玩态';

  @override
  String get ideCmdSwitchWrite => '切换模式：NovelWriter 写作态';

  @override
  String get ideCmdHotReloadWorldbook => '游玩：热重载最新世界书';

  @override
  String get ideWelcomeTopSubtitle => '世界树创作与运行工作台';

  @override
  String get ideWelcomeStartTitle => '开始';

  @override
  String get ideWelcomeStartLead => '打开本地目录与 Git、CLI、AI Agent 实时互通，或一键创建热生长世界。';

  @override
  String get ideWelcomeActionOpenLocalTitle => '打开本地项目文件夹';

  @override
  String get ideWelcomeActionOpenLocalDesc =>
      '直接读写磁盘目录，与 ygg CLI、Git 及外部 AI Agent 实时协同';

  @override
  String get ideWelcomeActionNewLocalTitle => '新建本地世界书项目';

  @override
  String get ideWelcomeActionNewLocalDesc => '在指定空文件夹生成 0 错误规范骨架并直入工作台';

  @override
  String get ideWelcomeActionImportTitle => '导入角色卡或世界包';

  @override
  String get ideWelcomeActionImportDesc =>
      '支持 .png / .json 角色卡与 .zip 完整世界包，导入后直入工作台';

  @override
  String get ideWelcomeActionHotGrowthTitle => '一句开世界（热生长）';

  @override
  String get ideWelcomeActionHotGrowthDesc => '零预设一句话创建应用内世界，创建后直接进入游玩态';

  @override
  String get ideWelcomeProjectsTitle => '项目与世界';

  @override
  String get ideWelcomeSectionRecentLocal => '最近本地项目';

  @override
  String get ideWelcomeSectionAppWorlds => '应用内世界与体验项目';

  @override
  String get ideWelcomeTagLocalDir => '本地目录';

  @override
  String get ideWelcomeTagBundled => '内置体验';

  @override
  String get ideWelcomeTagAppWorld => '应用内世界';

  @override
  String get ideWelcomeEmptyLocal => '尚未打开本地项目目录，可从左侧打开或新建项目。';

  @override
  String get ideWelcomeOpenInWorkbench => '进入工作台';

  @override
  String get ideBackToWelcome => '返回欢迎页';

  @override
  String get ideSwitchProjectTooltip => '切换项目或返回欢迎页';

  @override
  String get ideSwitchProjectRecentHeader => '最近本地项目';

  @override
  String get ideSwitchProjectWorldsHeader => '应用内世界';

  @override
  String get ideSwitchProjectOpenFolder => '打开本地项目文件夹…';

  @override
  String get ideRailExplorer => '资源管理器';

  @override
  String get ideRailTerminal => '内置终端';

  @override
  String get ideSplitRightTooltip => '在右侧分屏固定或关闭可视化视图';

  @override
  String get ideSplitRightLabel => '右侧分屏';

  @override
  String get ideCloseRightSplit => '关闭右侧分屏';

  @override
  String get idePlayHotReloadShort => '热重载世界书';

  @override
  String get idePlayLocalTooltip => '本地项目隔离试玩 · 存档存于应用数据目录，不污染本地世界书';

  @override
  String get ideVisRelDenseLabelsHint => '邻接边较多，放大至 115% 或悬停右侧清单查看边标签';

  @override
  String get ideNovelExportShort => '导出成书';
}
