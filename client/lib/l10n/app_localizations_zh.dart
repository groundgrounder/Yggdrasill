// ignore: unused_import
import 'package:intl/intl.dart' as intl;
import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for Chinese (`zh`).
class AppLocalizationsZh extends AppLocalizations {
  AppLocalizationsZh([String locale = 'zh']) : super(locale);

  @override
  String get appTitle => 'Yggdrasill';

  @override
  String get bootstrapSubtitle => 'v1.4.1 引擎诊断';

  @override
  String get bootstrapEditionBadge => '本地引擎';

  @override
  String get themeSwitchToDark => '切换暗色';

  @override
  String get themeSwitchToLight => '切换亮色';

  @override
  String get themeLabelLight => '亮色';

  @override
  String get themeLabelDark => '暗色';

  @override
  String get themeLabelSystem => '跟随系统';

  @override
  String get themePresetGallery => '素白';

  @override
  String get themePresetPaper => '暖纸';

  @override
  String get engineCardTitle => '引擎状态';

  @override
  String get engineCardSubtitle => '由 Rust QuickJS 加载核心引擎';

  @override
  String get engineStatusReady => 'QuickJS 已就绪';

  @override
  String get engineStatusLoading => '正在加载 Rust 内核…';

  @override
  String get engineStatusError => '内核加载异常';

  @override
  String get engineMetricVersion => '内核版本';

  @override
  String get engineMetricRuntime => '运行时';

  @override
  String get engineMetricRuntimeValue => 'Rust, rquickjs, rustls';

  @override
  String get engineMetricBundleSize => '引擎体积';

  @override
  String get engineMetricFingerprint => 'SHA-256 校验值';

  @override
  String get engineRetryAction => '重新读取状态';

  @override
  String get selfCheckSectionTitle => '引擎自检';

  @override
  String get selfCheckSectionLead => '经由 Rust 与 QuickJS 依次执行世界开局、上下文构建与规则检查。';

  @override
  String get selfCheckRunAction => '运行自检';

  @override
  String get selfCheckRunningAction => '自检执行中…';

  @override
  String get selfCheckEmptyTitle => '尚未运行自检';

  @override
  String get selfCheckEmptyBody => '运行后将展示各阶段耗时、校验计数与上下文预览。';

  @override
  String get selfCheckErrorTitle => '自检执行未通过';

  @override
  String get selfCheckSummaryPassed => '引擎自检全部通过';

  @override
  String selfCheckDurationMs(int ms) {
    return '$ms ms';
  }

  @override
  String get selfCheckStepSandbox => '1. 世界开局初始化';

  @override
  String get selfCheckStepContext => '2. 上下文构建';

  @override
  String get selfCheckStepCheck => '3. 世界书规则检查';

  @override
  String selfCheckSandboxDetail(int floor, int fileCount, String currentTime) {
    return '初始第 $floor 轮 · 文件 $fileCount 份 · 当前时间 $currentTime';
  }

  @override
  String selfCheckContextDetail(int charCount) {
    return '共 $charCount 字符 · 协议与世界状态标签齐全';
  }

  @override
  String selfCheckCheckDetail(int errorCount, int hintCount, int fileCount) {
    return '$errorCount 错误 · $hintCount 提示 · 检查 $fileCount 个文件';
  }

  @override
  String get selfCheckPreviewTitle => '上下文节选';

  @override
  String get readingSampleTitle => '排版预览';

  @override
  String get readingSampleBody => '秋雨落在青石巷口，灯笼的光在湿漉漉的瓦檐下微微摇晃。远处传来更鼓声，夜色渐深。';

  @override
  String get readingSampleMeta => '行高 1.75，字号 16 pt';

  @override
  String bundleBytesFormat(String kb) {
    return '$kb KB';
  }

  @override
  String get commonBack => '返回';

  @override
  String get commonCancel => '取消';

  @override
  String get commonConfirm => '确认';

  @override
  String get commonSave => '保存';

  @override
  String get commonDelete => '删除';

  @override
  String get commonRetry => '重试';

  @override
  String get commonMore => '更多';

  @override
  String get commonEmpty => '暂无内容';

  @override
  String get libraryTitle => '我的作品';

  @override
  String get libraryActionNewWorld => '新建作品';

  @override
  String get libraryActionImport => '导入';

  @override
  String get libraryActionSettings => '设置';

  @override
  String libraryFloorCount(int floor) {
    return '第 $floor 轮';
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
  String get libraryMenuDelete => '删除作品';

  @override
  String get libraryEmptyTitle => '暂无作品';

  @override
  String get libraryEmptyBody => '可新建作品，或从角色卡、世界包导入。';

  @override
  String get libraryActionSamples => '示例';

  @override
  String get librarySampleSanguoTitle => '《三国演义》';

  @override
  String get librarySampleCamelotTitle => '《卡美洛的崛起》';

  @override
  String librarySampleInstallAction(String title) {
    return '装入$title';
  }

  @override
  String librarySampleRestoreAction(String title) {
    return '重置$title';
  }

  @override
  String get libraryMenuResetBundled => '重置示例作品';

  @override
  String get libraryResetBundledTitle => '重置示例作品';

  @override
  String libraryResetBundledBody(String title) {
    return '将$title恢复为当前内置最新版本。你在该示例中的改动会被清除，其他作品不受影响。';
  }

  @override
  String get libraryResetBundledConfirm => '重置';

  @override
  String get libraryDeleteConfirmTitle => '删除这部作品？';

  @override
  String libraryDeleteConfirmBody(String title) {
    return '将永久移除「$title」的本地世界书文件与全部扮演存档，此操作不可撤销。';
  }

  @override
  String libraryImportSuccess(String title) {
    return '已导入「$title」';
  }

  @override
  String libraryImportError(String detail) {
    return '导入失败：$detail';
  }

  @override
  String libraryExportSuccess(String path, String kb) {
    return '已导出至 $path（$kb KB）';
  }

  @override
  String libraryExportError(String detail) {
    return '导出失败：$detail';
  }

  @override
  String get libraryNewDialogTitle => '新建作品';

  @override
  String get libraryNewFieldTitle => '作品名称';

  @override
  String get libraryNewFieldTitleHint => '例如：潮汐灯塔镇';

  @override
  String get libraryNewFieldPremise => '世界背景（可选）';

  @override
  String get libraryNewFieldPremiseHint => '例如：海雾常年不散的群岛港城，旧灯塔每逢满潮便会响起无人敲击的铜钟。';

  @override
  String get libraryNewFieldProtagonist => '主角（可选）';

  @override
  String get libraryNewFieldProtagonistHint => '例如：林墨';

  @override
  String get libraryNewFieldOpening => '开场白（可选）';

  @override
  String get libraryNewFieldOpeningHint => '暮色降临，木栈道尽头的铜灯次第亮起…';

  @override
  String get libraryNewCreateAction => '创建作品';

  @override
  String get libraryNewTitleRequired => '请填写作品名称或世界背景';

  @override
  String get libraryNewAdvancedToggle => '高级';

  @override
  String get libraryImportDialogTitle => '选择要导入的文件';

  @override
  String get settingsTitle => '设置';

  @override
  String get settingsAutoSavingStatus => '保存中…';

  @override
  String get settingsAutoSavedStatus => '已自动保存';

  @override
  String get settingsAutoSaveFailedStatus => '自动保存失败';

  @override
  String get settingsSectionPrimary => '主力模型';

  @override
  String get settingsSectionPrimaryLead => '填写以下 3 项即可使用；未开启独立后台模型时默认复用主力模型。';

  @override
  String get settingsFieldBaseUrl => 'API Base URL';

  @override
  String get settingsFieldBaseUrlHint => 'https://api.openai.com/v1';

  @override
  String get settingsFieldApiKey => 'API Key';

  @override
  String get settingsFieldApiKeyHint => '启用云端同步后，密钥会随设置加密同步。';

  @override
  String get settingsFieldModel => '模型名称';

  @override
  String get settingsFieldModelHint =>
      '例如：gpt-4o, deepseek-chat, gemini-2.5-pro';

  @override
  String get settingsModelsRefreshTooltip => '刷新可用模型列表';

  @override
  String get settingsModelsSelectTooltip => '选择可用模型';

  @override
  String settingsModelsFetchFailed(String detail) {
    return '读取模型列表失败：$detail';
  }

  @override
  String get settingsReasoningEffortLabel => '思考档位';

  @override
  String get settingsReasoningEffortPrefix => '思考档位：';

  @override
  String get reasoningEffortDefault => '默认';

  @override
  String get reasoningEffortLow => '低';

  @override
  String get reasoningEffortMedium => '中';

  @override
  String get reasoningEffortHigh => '高';

  @override
  String get settingsTestConnection => '测试连接';

  @override
  String get settingsTestingConnection => '正在测试…';

  @override
  String settingsTestPassed(int ms, String preview) {
    return '连接成功（$ms 毫秒）：$preview';
  }

  @override
  String settingsTestFailed(String detail) {
    return '连接未通过：$detail';
  }

  @override
  String get settingsPrimaryParamsHeading => '采样参数（可选）';

  @override
  String get settingsSectionAdvanced => '进阶设置';

  @override
  String get settingsSectionAdvancedLead => '设置独立后台模型、应答格式与内置技能权限。';

  @override
  String get settingsSeparateBookkeeper => '使用独立后台模型';

  @override
  String get settingsSeparateBookkeeperDesc => '后台状态同步与轻量任务不携带聊天历史，可单独指定轻量模型。';

  @override
  String get settingsBookkeeperBaseUrl => '后台模型 API Base URL';

  @override
  String get settingsBookkeeperApiKey => '后台模型 API Key';

  @override
  String get settingsBookkeeperModel => '后台模型名称';

  @override
  String get settingsResponseModeLabel => '后台模型应答格式';

  @override
  String get settingsResponseModePromptJson => '提示词要求 JSON（推荐）';

  @override
  String get settingsResponseModeJsonSchema => '结构化输出 json_schema';

  @override
  String get settingsTemperatureLabel => '采样温度（Temperature）';

  @override
  String get settingsMaxTokensHint => '留空由模型默认决定';

  @override
  String get settingsMaxTokensLabel => '最大输出长度（Max Tokens）';

  @override
  String get settingsSectionReading => '阅读';

  @override
  String get settingsThemePresetLabel => '主题风格';

  @override
  String get settingsThemeModeLabel => '外观模式';

  @override
  String get settingsLanguageLabel => '界面语言';

  @override
  String get settingsLanguageSystem => '跟随系统';

  @override
  String get settingsLanguageEn => 'English';

  @override
  String get settingsLanguageZh => '简体中文';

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
      '秋雨落在青石巷口，灯笼的光在湿漉漉的瓦檐下轻轻摇晃。远处传来更鼓声，夜色渐深。';

  @override
  String get settingsSectionDiagnostics => '引擎诊断';

  @override
  String get settingsDiagnosticsSubtitle => '查看引擎状态并运行自检';

  @override
  String get settingsOpenDiagnostics => '打开诊断台';

  @override
  String get playMenuCanonize => '导入聊天记录';

  @override
  String get playMenuExportPng => '导出 .png 成品卡';

  @override
  String get playMenuExportZip => '导出 .zip 世界包';

  @override
  String get playMenuSaves => '存档管理';

  @override
  String get playTooltipGrowthInbox => '设定变更';

  @override
  String get playTooltipStateDrawer => '当前状态';

  @override
  String get playTooltipWorldViewer => '世界';

  @override
  String get playPlayerLabel => '你';

  @override
  String get playOpeningTag => '开场白';

  @override
  String playFloorTag(int floor) {
    return '第 $floor 轮';
  }

  @override
  String get playStreamingStatus => '正在生成…';

  @override
  String get playBookkeepingStatus => '正在更新状态…';

  @override
  String get playStopGeneration => '停止';

  @override
  String get playInputHint => '输入行动或对话…';

  @override
  String get playSendTooltip => '发送';

  @override
  String get playActionRegenerate => '重新生成';

  @override
  String get playActionRollback => '回退一轮';

  @override
  String get playRollbackConfirmTitle => '回退至上一轮？';

  @override
  String playRollbackConfirmBody(int floor) {
    return '将撤回第 $floor 轮的正文内容与本轮状态更新。';
  }

  @override
  String get playRollbackWithGrowthLabel => '同时撤回本轮新增的设定变更';

  @override
  String playRollbackWithGrowthCountLabel(int count) {
    return '同时撤回本轮新增的设定变更（$count 项）';
  }

  @override
  String get playModelNotConfiguredTitle => '尚未配置模型连接';

  @override
  String get playModelNotConfiguredBody => '可先浏览开场白、当前状态与世界设定；如需开始扮演，请先配置模型。';

  @override
  String get playOpeningGreetingSection => '开场白';

  @override
  String get playOpeningGreetingModePreset => '预设';

  @override
  String get playOpeningGreetingModeAi => 'AI 生成';

  @override
  String get playOpeningGreetingModeCustom => '自定';

  @override
  String get playOpeningGreetingFallbackNotice =>
      '当前方案未配置独立开场白，将展示方案概述；也可切换「AI 生成」创作第一幕。';

  @override
  String get playOpeningGreetingAiHintLabel => '开场提示（可选）';

  @override
  String get playOpeningGreetingAiHintPlaceholder => '例如：从雨夜入城写起，先描写街巷动静';

  @override
  String get playOpeningGreetingCustomLabel => '开场白正文';

  @override
  String get playOpeningGreetingCustomHint => '输入第一幕开场白正文…';

  @override
  String get playOpeningGreetingCustomRequired => '请输入开场白正文';

  @override
  String get playOpeningGenerateAction => '生成开场白';

  @override
  String get playOpeningEmptyHint => '当前存档暂无开场白，可点击「生成开场白」或直接输入开始扮演。';

  @override
  String get playGoConfigureModel => '去配置模型';

  @override
  String get playBookkeeperWarningPrefix => '正文已保留，状态同步提示：';

  @override
  String get playSavesSheetTitle => '存档管理';

  @override
  String get playSavesCreateAction => '新建存档';

  @override
  String get playSavesCreateHint => '存档名称（例如：分支二）';

  @override
  String get playSavesActiveTag => '当前';

  @override
  String get playSavesRenameAction => '重命名';

  @override
  String get playSavesRenameDialogTitle => '重命名存档';

  @override
  String get playSavesNameRequired => '请输入存档名称';

  @override
  String get playSavesDeleteConfirmTitle => '删除存档';

  @override
  String playSavesDeleteConfirmBody(String name) {
    return '确认删除存档「$name」？删除后不可恢复。';
  }

  @override
  String playSavesResetConfirmBody(String name) {
    return '「$name」是当前仅有的存档，删除后将重置为新的默认存档。';
  }

  @override
  String get growthSheetTitle => '设定变更';

  @override
  String get growthSheetEmpty => '当前没有待审阅的设定变更。开始互动后，新出场人物与地点会自动汇总于此。';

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
  String get growthStatusEdited => '已修改';

  @override
  String get growthStatusDiscarded => '已丢弃';

  @override
  String get growthActionAccept => '接受';

  @override
  String get growthAcceptAllAction => '全部接受';

  @override
  String get growthAutoApproveSwitchLabel => '自动通过';

  @override
  String growthInlineViewMore(int count) {
    return '查看其余 $count 项';
  }

  @override
  String get growthActionEdit => '编辑';

  @override
  String get growthActionDiscard => '丢弃';

  @override
  String get growthEditDialogTitle => '编辑条目';

  @override
  String get growthEditFieldTitle => '名称';

  @override
  String get growthEditFieldSummary => '说明';

  @override
  String get stateDrawerTitle => '当前状态';

  @override
  String get stateDrawerReadonlyBadge => '只读';

  @override
  String get stateSectionAnchor => '当前时空';

  @override
  String get stateLabelWorldline => '故事线';

  @override
  String get stateLabelWorldlineDefault => '初始故事线';

  @override
  String get stateLabelTime => '当前时间';

  @override
  String get stateLabelLocation => '当前位置';

  @override
  String get stateSectionPresent => '出场角色';

  @override
  String get statePresentTag => '在场';

  @override
  String get stateAppearedTag => '已出场';

  @override
  String get statePlayerTag => '玩家';

  @override
  String get stateSectionVariables => '本局变量';

  @override
  String get stateSectionHooks => '活跃伏笔';

  @override
  String get stateSectionReceipts => '近期记录';

  @override
  String get viewerReadonlyBadge => '只读';

  @override
  String get viewerTabTree => '事件树';

  @override
  String get viewerTabCharacters => '角色档案';

  @override
  String get viewerTabWorld => '世界设定';

  @override
  String get viewerAllWorldlines => '全部故事线';

  @override
  String get viewerResetZoom => '重置缩放';

  @override
  String get viewerLegendCurrent => '当前节点';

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
  String get viewerEmptyTree => '当前作品尚无事件节点，随着扮演推进会自动记录。';

  @override
  String get viewerEmptyCharacters => '未找到匹配的角色档案';

  @override
  String get viewerEmptySettings => '未找到匹配的世界设定';

  @override
  String get viewerSectionLocations => '地点库';

  @override
  String get viewerSectionFactions => '势力库';

  @override
  String get viewerSectionEquipments => '装备库';

  @override
  String get viewerSectionOverview => '世界概况';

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
  String get canonizeDialogTitle => '导入聊天记录';

  @override
  String get canonizeDialogSubtitle =>
      '提取外部 .jsonl 聊天记录中的剧情进展，生成续章开局方案写入当前世界书。';

  @override
  String get canonizePickFileAction => '选择 .jsonl 文件';

  @override
  String get canonizePlanIdLabel => '续章方案名称（可选）';

  @override
  String get canonizePlanIdHint => '留空自动按时间命名';

  @override
  String canonizePreviewSummary(int floors, int yggFloors, int turns) {
    return '共提取 $floors 轮（含世界树快照 $yggFloors 轮）· 有效对话 $turns 条';
  }

  @override
  String canonizePatchedFilesTitle(int count) {
    return '待写入文件（$count 份）';
  }

  @override
  String get canonizeApplyAction => '确认导入';

  @override
  String canonizeAppliedSuccess(String planId) {
    return '已导入聊天记录，生成开局方案：$planId';
  }

  @override
  String get libraryMenuEnterNovel => '进入写作';

  @override
  String libraryNovelChapterBadge(int count) {
    return '$count 章';
  }

  @override
  String get worldModePlay => '扮演';

  @override
  String get worldModeNovel => '写作';

  @override
  String get novelTitleFallback => '写作';

  @override
  String get novelDrawerTooltip => '目录';

  @override
  String get novelModeEdit => '编辑';

  @override
  String get novelModePreview => '阅读';

  @override
  String get novelEmptyTitle => '暂无章节';

  @override
  String get novelEmptyBody => '稿件独立存放在作品内的正文目录中，不影响世界书校验与角色卡导出。';

  @override
  String get novelCreateFirstChapter => '新建第一章';

  @override
  String get novelChapterTitleHint => '输入章节标题…';

  @override
  String get novelBodyHint => '开始写作，支持 Markdown 格式。';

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
  String get novelAnchorEditTooltip => '章节设定';

  @override
  String get novelAnchorOmniscient => '全知视角';

  @override
  String novelAnchorPovLabel(String name) {
    return '视角：$name';
  }

  @override
  String get novelAnchorTimeUnset => '未设时间';

  @override
  String novelSourceFloorTag(int from, int to) {
    return '改编自第 $from–$to 轮';
  }

  @override
  String get novelToolPovContinue => '续写';

  @override
  String get novelToolContinueShort => '续写';

  @override
  String get novelToolConsistency => '防吃书';

  @override
  String get novelToolWorldRef => '世界参考';

  @override
  String get novelToolExport => '导出';

  @override
  String novelStreamingBannerTitle(int count) {
    return '续写草稿（已屏蔽 $count 项未来事件）';
  }

  @override
  String get novelStreamingRunning => '正在续写…';

  @override
  String get novelStreamingAccept => '追加到正文';

  @override
  String get novelStreamingDiscard => '丢弃';

  @override
  String get novelStreamingStop => '停止';

  @override
  String get novelStreamingAppendedToast => '已将续写草稿追加至正文';

  @override
  String get novelModelNotConfiguredBody =>
      '可随时写作、编辑章节设定并运行防吃书检查；如需使用续写、AI 校对或从扮演记录改编，请先配置模型。';

  @override
  String get novelDrawerHeaderBookMeta => '书目设置';

  @override
  String get novelDrawerAdaptFromPlay => '从扮演记录改编';

  @override
  String get novelDrawerNewChapter => '新建章节';

  @override
  String get novelDrawerNewBranch => '新建故事线';

  @override
  String get novelDrawerEmptyBranch => '暂无章节';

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
  String get novelDialogChapterTitleHint => '例如：第一章 涿县榜文';

  @override
  String get novelDialogDeleteChapterTitle => '删除章节？';

  @override
  String novelDialogDeleteChapterBody(String title) {
    return '将从正文目录永久移除《$title》及其正文文件，不影响世界书本体。';
  }

  @override
  String get novelDialogNewBranchTitle => '新建故事线';

  @override
  String get novelDialogEditBranchTitle => '编辑故事线';

  @override
  String get novelDialogBranchTitleLabel => '故事线名称';

  @override
  String get novelDialogBranchTitleHint => '例如：假如桃园未结义';

  @override
  String get novelDialogBranchPremiseLabel => '分支前提';

  @override
  String get novelDialogBranchPremiseHint => '描述这条故事线的起始前提或关键转折…';

  @override
  String get novelDialogBranchBaseTimeLabel => '分叉时间';

  @override
  String get novelDialogBranchExcludeEventsLabel => '排除事件（可选）';

  @override
  String get novelDialogDeleteBranchTitle => '删除故事线？';

  @override
  String novelDialogDeleteBranchBody(String title) {
    return '将删除故事线「$title」及其下属全部章节。';
  }

  @override
  String get novelDialogBookMetaTitle => '书目设置';

  @override
  String get novelDialogBookTitleLabel => '书名';

  @override
  String get novelDialogAuthorNoteLabel => '作者注（导出书稿时附于卷首）';

  @override
  String get novelDialogDefaultStyleLabel => '默认写作风格指引';

  @override
  String get novelAnchorSheetTitle => '章节设定';

  @override
  String get novelAnchorFieldWorldline => '故事线';

  @override
  String get novelAnchorFieldTime => '时间';

  @override
  String get novelAnchorFieldEvent => '关联事件（可选）';

  @override
  String get novelAnchorFieldPov => '视角';

  @override
  String get novelAnchorFieldTargetEvent => '铺垫事件（可选）';

  @override
  String get novelAnchorFieldOutline => '场景大纲';

  @override
  String get novelAnchorFieldOutlineHint => '简述本章起承转合、出场人物与核心冲突…';

  @override
  String get novelAnchorOptionNone => '不限定';

  @override
  String get novelAnchorSaveAction => '保存设定';

  @override
  String get novelAnchorSavedToast => '已保存章节设定';

  @override
  String get novelCheckSheetTitle => '防吃书';

  @override
  String get novelCheckDeterministicHeader => '规则检查';

  @override
  String novelCheckStatsSummary(int events, int characters) {
    return '已扫描 $events 项未来事件与 $characters 组角色档案';
  }

  @override
  String get novelCheckAllClearTitle => '防吃书检查通过';

  @override
  String get novelCheckAllClearBody => '当前正文未发现未来事件剧透、纪年倒错或角色状态冲突。';

  @override
  String get novelCheckDeepHeader => 'AI 校对';

  @override
  String get novelCheckRunDeepAction => '运行 AI 校对';

  @override
  String get novelCheckDeepRunning => '正在校对…';

  @override
  String get novelCheckDeepEmpty => '未发现明显的口吻走样或视角越界问题。';

  @override
  String get novelCheckEvidenceLabel => '世界书依据';

  @override
  String get novelCheckSuggestionLabel => '修改建议';

  @override
  String get novelCheckSeverityError => '冲突';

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
  String get novelWorldRefCharactersTitle => '当前视角可见人物';

  @override
  String get novelWorldRefEventsTitle => '当前时间前已发生事件';

  @override
  String get novelWorldRefPovTag => '当前视角';

  @override
  String get novelWorldRefParticipatedTag => '视角亲历';

  @override
  String get novelWorldRefEmptyEvents => '当前时间前暂无已发生事件';

  @override
  String get novelWorldRefEmptyChars => '当前视角下暂无可见角色档案';

  @override
  String get novelAdaptTitle => '从扮演记录改编';

  @override
  String get novelAdaptSubtitle => '选择扮演存档和轮次区间，整理分章草案后生成章节正文。';

  @override
  String get novelAdaptSaveLabel => '扮演存档';

  @override
  String get novelAdaptFromFloor => '起始轮次';

  @override
  String get novelAdaptToFloor => '结束轮次';

  @override
  String get novelAdaptStylePresetLabel => '文风预设';

  @override
  String get novelAdaptStyleLabel => '文风要求（可选）';

  @override
  String get novelAdaptStyleHint => '例如：克制细腻、古风白话、紧凑悬疑';

  @override
  String get novelAdaptPreviewPlanAction => '生成分章草案';

  @override
  String get novelAdaptPlanSectionTitle => '分章草案';

  @override
  String novelAdaptSectionFloorSpan(int from, int to, int count) {
    return '第 $from–$to 轮 · 共 $count 轮';
  }

  @override
  String get novelAdaptGenerateAction => '生成章节';

  @override
  String get novelAdaptGenerating => '正在生成章节…';

  @override
  String novelAdaptCreatedToast(String title) {
    return '已生成章节：《$title》';
  }

  @override
  String get novelExportDialogTitle => '导出书稿';

  @override
  String get novelExportScopeLabel => '导出范围';

  @override
  String get novelExportScopeAll => '全部故事线';

  @override
  String get novelExportScopeCurrentChapter => '仅当前章';

  @override
  String get novelExportFormatLabel => '导出格式';

  @override
  String get novelExportFormatMd => 'Markdown';

  @override
  String get novelExportFormatEpub => 'EPUB 3';

  @override
  String get novelExportFormatTxt => '纯文本';

  @override
  String get novelExportAction => '导出';

  @override
  String novelExportSuccess(int chapters, String kb, String path) {
    return '已导出 $chapters 章（$kb KB）至 $path';
  }

  @override
  String libraryRecentLocalFileCount(int count) {
    return '$count 个文件';
  }

  @override
  String get libraryNewLocalDirLabel => '使用指定目录';

  @override
  String get libraryNewLocalDirHint => '选择空目录或输入新建文件夹路径';

  @override
  String get libraryNewLocalPickDir => '选择目录';

  @override
  String get libraryOpenLocalDialogTitle => '选择作品目录';

  @override
  String get ideSearchBoxPlaceholder => '搜索文件或命令…';

  @override
  String get ideSearchShortcutHint => 'Ctrl+P';

  @override
  String get ideToolInspectNow => '重新校验';

  @override
  String get ideToolNewEntity => '新建设定…';

  @override
  String get ideToolFormatPreview => '批量格式化';

  @override
  String get ideToolMigratePreview => '角色档案迁移';

  @override
  String get ideToolImportCard => '导入角色卡…';

  @override
  String get ideToolExportPng => '导出 .png 成品卡';

  @override
  String get ideToolExportZip => '导出 .zip 世界包';

  @override
  String get ideExplorerTitle => '文件';

  @override
  String get ideExplorerFilterHint => '筛选文件路径…';

  @override
  String get ideExplorerNewEntityTooltip => '新建设定';

  @override
  String get ideExplorerRefreshTooltip => '刷新文件列表';

  @override
  String get ideExplorerSectionWorldbook => '世界书';

  @override
  String get ideExplorerSectionFace => '卡面设置';

  @override
  String get ideExplorerSectionAppearance => '外观主题';

  @override
  String get ideExplorerSectionNovel => '写作稿件';

  @override
  String get ideExplorerEmptyFilter => '未找到匹配的文件';

  @override
  String get ideExplorerMenuNewHere => '新建设定';

  @override
  String get ideExplorerMenuRename => '重命名';

  @override
  String get ideExplorerMenuDelete => '删除文件';

  @override
  String get ideExplorerMenuDiff => '查看改动';

  @override
  String get ideViewYaml => 'YAML';

  @override
  String get ideViewForm => '表单';

  @override
  String get ideViewDiff => '改动';

  @override
  String get ideActionSoftWrap => '自动换行';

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
  String get ideExternalChangeBanner => '该文件已在外部修改';

  @override
  String get ideExternalReload => '重新加载';

  @override
  String get ideExternalKeep => '保留当前编辑';

  @override
  String get ideExternalViewDiff => '查看改动';

  @override
  String ideFoldLinesIndicator(int count) {
    return '已折叠 $count 行';
  }

  @override
  String ideYamlStatusLine(int line, int total) {
    return '第 $line 行 · 共 $total 行';
  }

  @override
  String get ideAutocompleteTitle => '引用补全';

  @override
  String get ideAutocompleteEmpty => '暂无匹配项';

  @override
  String ideGotoDefNotFound(String token) {
    return '未找到「$token」的定义';
  }

  @override
  String ideFormExtraFieldsNotice(int count) {
    return '已保留 $count 项扩展字段及文档头部注释，保存时保持原样。';
  }

  @override
  String get ideFormUnsupportedTitle => '当前文件不支持表单视图';

  @override
  String get ideFormBackToYaml => '返回 YAML 源码';

  @override
  String get ideFormAddItem => '添加';

  @override
  String get ideFormPickRef => '选取引用';

  @override
  String get ideFormListItemHint => '输入新条目后按回车添加…';

  @override
  String get ideFormYamlBlockHint => '结构化 YAML 子块（保持标准 2 空格缩进）';

  @override
  String get ideDiffTitleDiskVsBuffer => '已保存内容对比当前修改';

  @override
  String ideDiffTitleToolPreview(String tool, String path) {
    return '$tool 变更预览：$path';
  }

  @override
  String get ideDiffLeftDisk => '已保存内容';

  @override
  String get ideDiffRightBuffer => '当前修改';

  @override
  String get ideDiffLeftBefore => '变更前';

  @override
  String get ideDiffRightAfter => '预览结果';

  @override
  String get ideDiffNoChanges => '两份文本一致，暂无差异';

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
  String get ideTabToolOutput => '输出';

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
  String get ideDiagSearchHint => '筛选';

  @override
  String get ideDiagEmpty => '当前筛选条件下没有问题。';

  @override
  String get ideDiagSendToTerminal => '发往终端';

  @override
  String get ideToolOutputEmpty => '尚未运行格式化或迁移任务，可在「工具」面板发起预览。';

  @override
  String get ideToolFormatName => '批量格式化';

  @override
  String get ideToolMigrateName => '角色档案迁移';

  @override
  String ideToolSummaryLine(int scanned, int changed, int errors) {
    return '扫描 $scanned 项 · 变更 $changed 个文件 · 异常 $errors 项';
  }

  @override
  String get ideToolApplyAll => '应用全部变更';

  @override
  String get ideToolAppliedBadge => '已应用';

  @override
  String get ideToolClear => '清空';

  @override
  String get ideToolActionCreate => '新增';

  @override
  String get ideToolActionUpdate => '改写';

  @override
  String get ideToolActionDelete => '删除';

  @override
  String get idePaletteSearchHint => '输入文件名、设定名称或 > 命令…';

  @override
  String get idePaletteEmpty => '未找到匹配的文件、设定或命令';

  @override
  String get idePaletteKindFile => '文件';

  @override
  String get idePaletteKindCommand => '命令';

  @override
  String get idePaletteHintKeys => '↑↓ 导航，Enter 跳转，Esc 关闭';

  @override
  String get ideNewEntityDialogTitle => '新建设定';

  @override
  String get ideNewEntityKindLabel => '设定类型';

  @override
  String get ideNewEntityIdLabel => '标识';

  @override
  String get ideNewEntityIdHint => '例如：青岚渡、苏青、春雨初至';

  @override
  String get ideNewEntityNameLabel => '展示名称（可选）';

  @override
  String get ideNewEntityLibraryLabel => '所属条目库';

  @override
  String get ideNewEntityGroupLabel => '所属角色组 ID';

  @override
  String get ideNewEntityCreateAction => '创建';

  @override
  String get ideEntityKindEvent => '事件';

  @override
  String get ideEntityKindChain => '事件串';

  @override
  String get ideEntityKindGroup => '角色组';

  @override
  String get ideEntityKindProfile => '角色档案';

  @override
  String get ideEntityKindEntry => '条目';

  @override
  String get ideEntityKindWorldline => '世界线';

  @override
  String get ideEntityKindOpeningPlan => '开局方案';

  @override
  String get ideEntityKindFace => '卡面设置';

  @override
  String get ideRenameDialogTitle => '重命名文件';

  @override
  String get ideRenamePathLabel => '新路径';

  @override
  String get ideDeleteDialogTitle => '删除文件？';

  @override
  String ideDeleteDialogBody(String path) {
    return '将从作品目录永久移除「$path」，此操作不可撤销。';
  }

  @override
  String ideToastSaved(String path) {
    return '已保存 $path';
  }

  @override
  String ideToastCreated(String path) {
    return '已创建设定：$path';
  }

  @override
  String get ideToastFormattedFile => '已按规范格式化当前文件';

  @override
  String ideToastBatchApplied(int count) {
    return '已写入 $count 项变更并重新校验';
  }

  @override
  String ideToastImportedCard(int count) {
    return '已导入角色卡至当前目录（共 $count 个文件）';
  }

  @override
  String ideToastExported(String path, String kb) {
    return '已导出至 $path（$kb KB）';
  }

  @override
  String ideToastOperationError(String detail) {
    return '操作失败：$detail';
  }

  @override
  String get ideSearchShortcutHintMac => '⌘P';

  @override
  String get ideVisWorldTree => '事件树';

  @override
  String get ideVisRelationGraph => '关系图';

  @override
  String get ideVisCharacterProfiles => '角色档案';

  @override
  String get ideVisWhatIf => '分支推演';

  @override
  String get ideVisContextPreview => '上下文预览';

  @override
  String get ideVisRefresh => '刷新视图';

  @override
  String get ideVisOpenSource => '打开源码';

  @override
  String get ideVisLoading => '正在加载视图…';

  @override
  String get ideVisEmpty => '当前世界书暂无可展示的数据';

  @override
  String get ideVisAllWorldlines => '全部故事线';

  @override
  String get ideVisSearchEventsHint => '搜索事件标题、ID 或参与者…';

  @override
  String get ideVisZoomFitAll => '适应画布';

  @override
  String ideVisTreeStats(int nodes, int edges) {
    return '$nodes 个事件 · $edges 条关联';
  }

  @override
  String get ideVisNodeTimeRange => '时间范围';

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
  String get ideVisNodeUnreachable => '当前条件下不可达';

  @override
  String get ideVisNodeDefaultBranch => '默认';

  @override
  String get ideVisSelectNodePrompt => '点击节点查看详情。';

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
  String get ideVisRelFilterAffiliation => '归属关系';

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
    return '聚焦：$name（$count 条直接关联）';
  }

  @override
  String get ideVisRelClearFocus => '取消聚焦';

  @override
  String get ideVisRelNeighborsTitle => '关联列表';

  @override
  String get ideVisCharSearchHint => '搜索角色组名称、别名或分类…';

  @override
  String ideVisCharPeriodCount(int count) {
    return '$count 个分期';
  }

  @override
  String get ideVisCharGroupBasicTitle => '基础信息';

  @override
  String get ideVisCharVersionsTitle => '角色版本';

  @override
  String get ideVisCharTimelineTitle => '分期时间轴';

  @override
  String get ideVisCharDefaultBadge => '默认分期';

  @override
  String get ideVisCharOverrideBadge => '分期变更';

  @override
  String get ideVisCharConditionLabel => '适用条件';

  @override
  String get ideVisCharEffectiveFieldsTitle => '当前档案';

  @override
  String get ideVisCharDeltaTitle => '较上期变化';

  @override
  String get ideVisCharDeltaEmpty => '较上期无变化';

  @override
  String get ideVisCharDeltaAdded => '新增';

  @override
  String get ideVisCharDeltaChanged => '变更';

  @override
  String get ideVisCharDeltaRemoved => '移除';

  @override
  String get ideVisCharAbilitiesTitle => '能力列表';

  @override
  String get ideVisCharImpressionTitle => '角色印象';

  @override
  String get ideVisWhatIfControlTitle => '推演设置';

  @override
  String get ideVisWhatIfWorldline => '故事线';

  @override
  String get ideVisWhatIfPlan => '开局方案';

  @override
  String get ideVisWhatIfPlanDefault => '默认（不指定方案）';

  @override
  String get ideVisWhatIfExcluded => '排除事件（设为未发生）';

  @override
  String get ideVisWhatIfBranches => '指定事件分支';

  @override
  String get ideVisWhatIfDisabledGroups => '停用角色组';

  @override
  String get ideVisWhatIfRun => '运行推演';

  @override
  String get ideVisWhatIfReset => '重置设置';

  @override
  String ideVisWhatIfAxisEnd(String end) {
    return '推演终点：$end';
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
    return '停滞事件串 $count';
  }

  @override
  String ideVisWhatIfStatChars(int count) {
    return '受影响角色 $count';
  }

  @override
  String get ideVisWhatIfIdleNotice => '调整推演条件后，点击「运行推演」查看结果。';

  @override
  String get ideVisWhatIfNoDiff => '当前推演与默认时间轴一致，可尝试排除事件、改选分支或停用角色组后再次运行。';

  @override
  String get ideVisWhatIfSectionRemoved => '推演中未发生';

  @override
  String get ideVisWhatIfSectionAdded => '推演新发生事件';

  @override
  String get ideVisWhatIfSectionBranch => '事件分支改变';

  @override
  String get ideVisWhatIfSectionStopped => '停滞的事件串';

  @override
  String get ideVisWhatIfSectionChars => '受影响角色';

  @override
  String get ideVisWhatIfSectionAnomalies => '推演异常';

  @override
  String get ideVisCtxControlTitle => '预览设置';

  @override
  String get ideVisCtxTimeAnchor => '时间（留空取默认）';

  @override
  String get ideVisCtxTimeHint => '例如：汉末0184年02月01日';

  @override
  String get ideVisCtxLocation => '当前地点';

  @override
  String get ideVisCtxLocationAuto => '自动（默认开局地点）';

  @override
  String get ideVisCtxLocationFilter => '按地点名称或 ID 筛选…';

  @override
  String get ideVisCtxCharacterFilter => '按角色名称、别名或 ID 筛选…';

  @override
  String get ideVisCtxFilterEmpty => '没有匹配项';

  @override
  String get ideVisCtxPresentGroups => '在场角色组';

  @override
  String get ideVisCtxInputLabel => '模拟玩家输入';

  @override
  String get ideVisCtxInputHint => '输入一段对话或行动以触发关键词与角色提及…';

  @override
  String get ideVisCtxBookkeeping => '包含状态更新规则';

  @override
  String get ideVisCtxRun => '更新预览';

  @override
  String get ideVisCtxIdleNotice => '调整预览设置后，点击「更新预览」查看上下文预览。';

  @override
  String ideVisCtxTotalChars(int count) {
    return '总字符数：$count';
  }

  @override
  String get ideVisCtxSectionsTitle => '各部分字符占比';

  @override
  String get ideVisCtxHitsTitle => '命中明细';

  @override
  String get ideVisCtxHitsExpand => '展开全部';

  @override
  String get ideVisCtxHitsCollapse => '收起明细';

  @override
  String get ideVisCtxHitExperienced => '已发生事件';

  @override
  String get ideVisCtxHitCandidates => '候选事件';

  @override
  String get ideVisCtxHitCharacters => '在场角色';

  @override
  String get ideVisCtxHitEntries => '命中条目';

  @override
  String get ideVisCtxRenderedTitle => '上下文正文';

  @override
  String get ideVisCtxCopy => '复制正文';

  @override
  String get ideVisCtxCopiedToast => '已复制上下文正文至剪贴板';

  @override
  String get ideTabTerminal => '终端';

  @override
  String get ideTerminalNew => '新建终端';

  @override
  String get ideTerminalClose => '关闭终端';

  @override
  String get ideTerminalDockToRight => '停靠至侧栏';

  @override
  String get ideTerminalDockToBottom => '停靠至底栏';

  @override
  String get ideTerminalEmpty => '尚未启动终端，点击「新建终端」在作品文件夹中打开命令行。';

  @override
  String ideTerminalSessionTitle(int index) {
    return '终端 $index';
  }

  @override
  String ideTerminalSentDiagToast(String rule) {
    return '已将诊断发送至终端：$rule';
  }

  @override
  String idePlayReloadedToast(int count) {
    return '已重新加载最新世界书（$count 份文件）';
  }

  @override
  String get ideLocalModePreparing => '正在加载工作台…';

  @override
  String get ideCmdOpenWorldTree => '打开事件树';

  @override
  String get ideCmdOpenRelationGraph => '打开关系图';

  @override
  String get ideCmdOpenCharacterProfiles => '打开角色档案';

  @override
  String get ideCmdOpenWhatIf => '打开分支推演';

  @override
  String get ideCmdOpenContextPreview => '打开上下文预览';

  @override
  String get ideCmdNewTerminal => '终端：新建终端';

  @override
  String get ideCmdHotReloadWorldbook => '重新加载世界书';

  @override
  String get ideWelcomeActionOpenLocalTitle => '打开目录';

  @override
  String get ideWelcomeActionNewLocalTitle => '新建作品';

  @override
  String get ideWelcomeActionImportTitle => '导入';

  @override
  String get ideWelcomeProjectsTitle => '我的作品';

  @override
  String get ideBackToWelcome => '返回欢迎页';

  @override
  String get ideSwitchProjectTooltip => '切换作品';

  @override
  String get ideSwitchProjectOpenFolder => '打开目录…';

  @override
  String get idePlayHotReloadShort => '重新加载世界书';

  @override
  String get ideVisRelDenseLabelsHint => '连线较多，可放大画布或悬停列表查看关系名称。';

  @override
  String get wbRailNovel => '写作';

  @override
  String get wbRailPlay => '扮演';

  @override
  String get wbRailWorld => '世界';

  @override
  String get wbRailFiles => '文件';

  @override
  String get wbRailTools => '工具';

  @override
  String get wbDrawerNovelTitle => '写作目录';

  @override
  String get wbDrawerPlayTitle => '扮演';

  @override
  String get wbDrawerPlaySectionSaves => '存档';

  @override
  String get wbDrawerWorldTitle => '世界';

  @override
  String get wbDrawerWorldSplitRightTooltip => '在分屏中打开';

  @override
  String get wbDrawerToolsTitle => '工具';

  @override
  String get wbDrawerToolsSectionCheck => '校验';

  @override
  String get wbDrawerToolsSectionPackage => '导入导出';

  @override
  String get wbDrawerToolsSectionTerminal => '终端';

  @override
  String get wbDrawerToolsOpenTerminal => '切换底部终端';

  @override
  String get wbToggleLeftSidebar => '切换左侧栏';

  @override
  String get wbToggleBottomPanel => '切换底部面板';

  @override
  String wbStatusClean(int hints) {
    return '0 错 · $hints 提示';
  }

  @override
  String wbStatusErrors(int errors, int hints) {
    return '$errors 错 · $hints 提示';
  }

  @override
  String wbStatusUnsaved(int count) {
    return '$count 未保存';
  }

  @override
  String get wbStatusTerminal => '终端';

  @override
  String wbStatusTerminalCount(int count) {
    return '终端（$count）';
  }

  @override
  String get wbPaneSplitTooltip => '拆分当前窗格';

  @override
  String get wbPaneSplitLabel => '拆分';

  @override
  String get wbPaneSplitRight => '向右拆分';

  @override
  String get wbPaneSplitDown => '向下拆分';

  @override
  String get wbPaneClosePane => '关闭窗格';

  @override
  String get wbTabMenuClose => '关闭';

  @override
  String get wbTabMenuCloseOthers => '关闭其他';

  @override
  String get wbTabMenuSplitRight => '向右拆分';

  @override
  String get wbTabMenuSplitDown => '向下拆分';

  @override
  String get wbTabMenuMoveToOtherPane => '移至另一窗格';

  @override
  String get wbTabNovelTitle => '写作';

  @override
  String get wbTabPlayTitle => '扮演';

  @override
  String get wbPaneEmptyTitle => '空窗格';

  @override
  String wbPaneEmptyHint(String shortcut) {
    return '从导航栏打开写作、扮演、世界或文件，或按 $shortcut 搜索。';
  }

  @override
  String get wbDropCenterHint => '合入此窗格';

  @override
  String get wbDropLeftHint => '向左拆分';

  @override
  String get wbDropRightHint => '向右拆分';

  @override
  String get wbDropTopHint => '向上拆分';

  @override
  String get wbDropBottomHint => '向下拆分';

  @override
  String get ideVisDensityPrefix => '显示：';

  @override
  String get ideVisDensityAutoShort => '自动';

  @override
  String get ideVisDensityMicroShort => '极简';

  @override
  String get ideVisDensityCompactShort => '紧凑';

  @override
  String get ideVisDensityStandardShort => '标准';

  @override
  String get ideVisDensityDetailShort => '详细';

  @override
  String get ideVisZoomInTooltip => '放大画布';

  @override
  String get ideVisZoomOutTooltip => '缩小画布';

  @override
  String get ideVisZoomFitShort => '适应';

  @override
  String get ideVisRelFilterPrefix => '关系：';

  @override
  String get ideDiagSeverityPrefix => '级别：';

  @override
  String get ideVisNarrowParams => '设置';

  @override
  String get ideVisNarrowResults => '结果';

  @override
  String get ideVisCharSelectPrefix => '角色：';

  @override
  String get menuAppAbout => '关于 Yggdrasill';

  @override
  String get menuAppSettings => '设置…';

  @override
  String get menuFile => '文件';

  @override
  String get menuFileNewEntity => '新建设定…';

  @override
  String get menuFileSave => '保存';

  @override
  String get menuFileCloseTab => '关闭标签';

  @override
  String get menuFileBackWelcome => '返回欢迎页';

  @override
  String get menuEdit => '编辑';

  @override
  String get menuEditCommandPalette => '命令面板…';

  @override
  String get menuEditFormatFile => '格式化当前文件';

  @override
  String get menuView => '视图';

  @override
  String get menuViewSplitRight => '向右拆分窗格';

  @override
  String get menuViewSplitDown => '向下拆分窗格';

  @override
  String get menuViewToggleSidebar => '切换左侧栏';

  @override
  String get menuViewToggleBottom => '切换底部面板';

  @override
  String get menuViewToggleTheme => '切换明暗主题';

  @override
  String get menuWindow => '窗口';

  @override
  String get menuWindowZoom => '缩放窗口';

  @override
  String get aboutLicenseNotice =>
      '客户端与核心引擎采用 GNU AGPL-3.0-only 与商业双许可；你创作的作品与世界书版权归你本人所有。';

  @override
  String get settingsSectionAbout => '关于';

  @override
  String get novelStorylineDefault => '初始故事线';

  @override
  String get novelDrawerStorylinesSection => '故事线';

  @override
  String get novelExportScopeCurrentStoryline => '当前故事线';

  @override
  String novelExportScopeStoryline(String title) {
    return '指定故事线：$title';
  }

  @override
  String get ideWelcomeRemoveRecent => '移出列表';

  @override
  String get wbToggleAgentPanel => '切换 AI 助手';

  @override
  String get menuViewToggleAgent => '切换 AI 助手';

  @override
  String get agentPanelTitle => 'AI 助手';

  @override
  String get agentSkillsBtn => '技能';

  @override
  String get agentHistoryBtn => '历史改动';

  @override
  String get agentCollapseTooltip => '收起面板';

  @override
  String get agentInputHint => '输入指令…';

  @override
  String get agentSendTooltip => '发送指令';

  @override
  String get agentStopAction => '停止';

  @override
  String get agentRunningStatus => '正在处理…';

  @override
  String agentSubcallRunning(String model) {
    return '正在调用模型：$model';
  }

  @override
  String agentSubcallDone(String model) {
    return '模型调用完成：$model';
  }

  @override
  String agentSubcallFailed(String model) {
    return '模型调用未通过：$model';
  }

  @override
  String agentSkillLoadedTag(String skill) {
    return '已加载技能：$skill';
  }

  @override
  String agentToolRunning(String tool) {
    return '正在执行：$tool';
  }

  @override
  String agentToolSuccess(String tool) {
    return '已完成：$tool';
  }

  @override
  String agentToolFailed(String tool) {
    return '未通过：$tool';
  }

  @override
  String agentStepSummary(int steps) {
    return '共执行 $steps 步';
  }

  @override
  String get agentStepLimitReached => '已达步数上限，可继续发送指令推进。';

  @override
  String get agentCancelledNotice => '已停止本次对话。';

  @override
  String get agentModelNotConfiguredBody =>
      '配置主力模型后，可在此直接调用内置技能、编辑世界书文件并审阅每轮改动。';

  @override
  String get agentQuickStartHeading => '快捷起步';

  @override
  String get agentQuickGroupWorld => '构筑世界';

  @override
  String get agentQuickGroupNovel => '写作';

  @override
  String get agentQuickGroupMap => '空间地图';

  @override
  String get agentQuickPromptWorldCheck => '检查当前作品的世界书，列出需要修复的问题并给出修改方案。';

  @override
  String get agentQuickPromptWorldRole => '帮我构思一位新出场角色，并按规范创建对应的角色档案文件。';

  @override
  String get agentQuickPromptNovelOutline => '扫描当前写作目录，梳理下一章的场景梗概与出场人物安排。';

  @override
  String get agentQuickPromptNovelReview => '对当前章节执行防吃书检查，指出时间线或人物设定的潜在矛盾。';

  @override
  String get agentQuickPromptMapCheck => '查看当前世界书的地点尺度与通道坐标，检查空间连接是否合理。';

  @override
  String get agentQuickPromptMapBasemap => '根据当前作品的地点坐标，规划并绘制一张静态 SVG 地形底图。';

  @override
  String get agentChangesCardTitle => '本轮文件改动';

  @override
  String agentChangesCountBadge(int count) {
    return '$count 份文件';
  }

  @override
  String get agentChangeKindCreated => '新增';

  @override
  String get agentChangeKindModified => '修改';

  @override
  String get agentChangeKindDeleted => '删除';

  @override
  String get agentRollbackAction => '撤销本轮改动';

  @override
  String get agentRolledBackBadge => '已撤销';

  @override
  String get agentRollbackConfirmTitle => '撤销本轮改动？';

  @override
  String agentRollbackConfirmBody(int count) {
    return '将把本轮改动的 $count 份文件恢复至执行前内容。';
  }

  @override
  String agentRollbackSuccessToast(int count) {
    return '已撤销 $count 份文件改动';
  }

  @override
  String get agentHistorySheetTitle => '历史改动';

  @override
  String get agentHistoryEmpty => '当前作品尚无 AI 助手文件改动记录。';

  @override
  String get agentSkillsSheetTitle => '技能';

  @override
  String agentSkillsVersionBadge(String tag, int count) {
    return '版本 $tag · $count 项技能';
  }

  @override
  String get agentSkillsOptionalTag => '可选';

  @override
  String get agentSkillCatWorldbuildingTitle => '世界构筑';

  @override
  String get agentSkillCatWorldbuildingDesc => '从零搭建或整理作品设定，建立角色、地点与事件脉络。';

  @override
  String get agentSkillCatNovelTitle => '写作';

  @override
  String get agentSkillCatNovelDesc => '按章与故事线推进正文写作，检查设定冲突并导出成书。';

  @override
  String get agentSkillCatCardExportTitle => '角色卡导出';

  @override
  String get agentSkillCatCardExportDesc => '可选扩展，用于导入已有角色卡、定制外观并打包检查。';

  @override
  String get agentSkillGuideName => '创作引导';

  @override
  String get agentSkillGuideSummary => '检查当前作品进度与缺口，引导选择合适的起步或整理步骤。';

  @override
  String get agentSkillReadName => '资料通读';

  @override
  String get agentSkillReadSummary => '通读长篇素材或大纲，整理人物、地点、势力与时间清单。';

  @override
  String get agentSkillFoundationName => '基础设定';

  @override
  String get agentSkillFoundationSummary => '建立作品纪年、规则分类、常用变量与世界概况等基础文件。';

  @override
  String get agentSkillEntriesName => '公共条目';

  @override
  String get agentSkillEntriesSummary => '整理地点、势力、物品与能力等公共条目，保持一物一文件。';

  @override
  String get agentSkillSkeletonName => '故事骨架';

  @override
  String get agentSkillSkeletonSummary => '搭建角色分组、事件因果关系、故事线与开局方案。';

  @override
  String get agentSkillProfileName => '角色档案';

  @override
  String get agentSkillProfileSummary => '按阶段编写角色基本信息与人物关系，保持当前阶段视角一致。';

  @override
  String get agentSkillScenesName => '事件正文';

  @override
  String get agentSkillScenesSummary => '补充事件详细经过、人物位置与经典对白，完善场景细节。';

  @override
  String get agentSkillEditName => '局部修订';

  @override
  String get agentSkillEditSummary => '按改动影响范围局部修改既有设定或正文，并执行必要校验。';

  @override
  String get agentSkillNovelName => '写作';

  @override
  String get agentSkillNovelSummary => '编排章节与分支故事线，按当前角色视角续写、检查并导出。';

  @override
  String get agentSkillMigrateName => '角色卡迁移';

  @override
  String get agentSkillMigrateSummary => '将已有角色卡或独立世界书拆解整理为当前作品设定目录。';

  @override
  String get agentSkillThemeName => '外观定制';

  @override
  String get agentSkillThemeSummary => '为导出角色卡配置界面配色与样式，并支持本地多端预览。';

  @override
  String get agentSkillPackName => '角色卡打包';

  @override
  String get agentSkillPackSummary => '确认卡面信息后离线打包角色卡文件，并核对输出完整性。';

  @override
  String get agentSkillPlaytestName => '角色卡检查';

  @override
  String get agentSkillPlaytestSummary => '离线检查已打包的角色卡，验证触发条件与基础运行状态。';

  @override
  String get agentSkillCanonizeName => '导入聊天记录';

  @override
  String get agentSkillCanonizeSummary => '从外部聊天记录中提取新事件与人物变化，经确认后写入设定。';

  @override
  String get agentSkillMapName => '空间地图';

  @override
  String get agentSkillMapSummary => '规划物理尺度、地点坐标与通道，测距核验并绘制对齐的静态安全 SVG 底图。';

  @override
  String get agentModelUnset => '未选择模型';

  @override
  String get agentModelRefreshAction => '刷新模型列表';

  @override
  String get agentModelDropdownTooltip => '切换当前模型';

  @override
  String get agentEffortDropdownTooltip => '切换思考档位';

  @override
  String get agentToolNameReadFile => '读取文件';

  @override
  String get agentToolNameWriteFile => '写入文件';

  @override
  String get agentToolNameEditFile => '编辑文件';

  @override
  String get agentToolNameDeleteFile => '删除文件';

  @override
  String get agentToolNameListFiles => '列出文件';

  @override
  String get agentToolNameSearchFiles => '检索文件';

  @override
  String get agentToolNameListSkills => '查看技能目录';

  @override
  String get agentToolNameLoadSkill => '加载技能说明';

  @override
  String get agentToolNameCheck => '世界书校验';

  @override
  String get agentToolNameStatus => '检查作品进度';

  @override
  String get agentToolNameContext => '预览上下文';

  @override
  String get agentToolNameWhatIf => '推演事件分支';

  @override
  String get agentToolNameTree => '生成事件树';

  @override
  String get agentToolNameFormat => '规范化格式';

  @override
  String get agentToolNameMigrate => '迁移角色档案';

  @override
  String get agentToolNameNovel => '操作写作稿件';

  @override
  String get agentToolNamePack => '打包角色卡';

  @override
  String get agentToolNameSubcall => '调用辅助模型';

  @override
  String get novelToolSync => '同步设定';

  @override
  String get novelToolPlayFromChapter => '从本章扮演';

  @override
  String get novelAccountedBadge => '已同步';

  @override
  String get novelSyncSheetTitle => '同步设定';

  @override
  String novelSyncReadyNotice(String model) {
    return '将使用当前模型「$model」提取本章新增或变更的世界书设定，经确认后再写入。';
  }

  @override
  String get novelSyncStartAction => '开始同步';

  @override
  String get novelSyncExtracting => '正在整理本章设定变更…';

  @override
  String get novelSyncValidating => '正在校验提案并生成预览…';

  @override
  String get novelSyncApplying => '正在写入世界书并标记本章…';

  @override
  String get novelSyncRetryExtract => '重新整理';

  @override
  String get novelSyncApplyAction => '确认更新世界书';

  @override
  String get novelSyncEmptyProposal => '本章正文未发现需要新增或更新的世界书事实。';

  @override
  String get novelSyncCheckPassedBadge => '世界书校验 0 错';

  @override
  String get novelSyncSectionRoles => '新增角色';

  @override
  String get novelSyncSectionEntries => '新增条目';

  @override
  String get novelSyncSectionEvents => '动态事件';

  @override
  String get novelSyncSectionConfirm => '确认事件';

  @override
  String novelSyncSectionFiles(int count) {
    return '待写入文件（$count 份）';
  }

  @override
  String novelSyncAppliedToast(int count) {
    return '已同步设定并写入 $count 份文件';
  }

  @override
  String get novelSyncNoModelNotice => '请先设置主力模型，再执行同步设定。';

  @override
  String novelStartPlaySuccessToast(String name) {
    return '已基于本章创建扮演存档：$name';
  }

  @override
  String get novelStartPlayDialogTitle => '从本章开始扮演';

  @override
  String get novelStartPlaySaveNameLabel => '存档名称（可选）';

  @override
  String get novelStartPlaySaveNameHint => '留空默认以章节标题命名';

  @override
  String get novelStartPlayConfirmAction => '开始扮演';

  @override
  String get settingsProviderPresetTooltip => '选择常用服务商';

  @override
  String get providerPresetDeepSeek => 'DeepSeek';

  @override
  String get providerPresetMiniMax => 'MiniMax';

  @override
  String get providerPresetGoogleAiStudio => 'Google AI Studio';

  @override
  String get providerPresetOpenAi => 'OpenAI';

  @override
  String get providerPresetOpenRouter => 'OpenRouter';

  @override
  String get providerPresetSiliconFlow => '硅基流动';

  @override
  String get settingsOnboardingAction => '新手引导';

  @override
  String onboardingStepProgress(int current, int total) {
    return '第 $current 步，共 $total 步';
  }

  @override
  String get onboardingSkipAction => '跳过';

  @override
  String get onboardingLaterAction => '稍后配置';

  @override
  String get onboardingPrevAction => '上一步';

  @override
  String get onboardingNextAction => '下一步';

  @override
  String get onboardingStep1Title => '欢迎使用 Yggdrasill';

  @override
  String get onboardingStep1Lead => '在一个工作台内完成写作、扮演与世界书整理。';

  @override
  String get onboardingFeatureNovelTitle => '写作';

  @override
  String get onboardingFeatureNovelDesc => '按章节与故事线推进正文，随时执行防吃书检查。';

  @override
  String get onboardingFeaturePlayTitle => '扮演';

  @override
  String get onboardingFeaturePlayDesc => '围绕世界设定自由互动，同步记录角色与事件变化。';

  @override
  String get onboardingFeatureWorldTitle => '世界书';

  @override
  String get onboardingFeatureWorldDesc => '用角色档案、事件树与关系图梳理完整世界设定。';

  @override
  String get onboardingStep2Title => '配置模型';

  @override
  String get onboardingStep2Lead => '选择常用服务商并填写密钥，也可跳过稍后再在设置中配置。';

  @override
  String get onboardingStep3Title => '开始创作';

  @override
  String get onboardingStep3Body => '现在可以打开内置示例作品熟悉界面，或直接进入工作台开始创作。';

  @override
  String onboardingModelReadyNotice(String model) {
    return '当前主力模型已就绪：$model。';
  }

  @override
  String get onboardingModelPendingNotice => '尚未配置主力模型，之后可随时在设置中填写。';

  @override
  String get onboardingOpenSampleAction => '打开示例作品';

  @override
  String get onboardingEnterWorkbenchAction => '进入工作台';

  @override
  String get ideTerminalCloseActive => '关闭当前终端';

  @override
  String get playOpeningDialogTitle => '调整开局';

  @override
  String get playOpeningPlanSection => '开局方案';

  @override
  String get playOpeningModeRoleplay => '扮演角色';

  @override
  String get playOpeningModeCustom => '新建角色';

  @override
  String get playOpeningRoleSearchHint => '搜索角色';

  @override
  String get playOpeningRoleEmpty => '当前作品暂无可扮演角色，可切换新建角色。';

  @override
  String get playOpeningCustomNameLabel => '角色姓名';

  @override
  String get playOpeningCustomNameHint => '例如：林渊';

  @override
  String get playOpeningCustomBioLabel => '身份简介（可选）';

  @override
  String get playOpeningCustomBioHint => '例如：游学四方的寒门士子';

  @override
  String get playOpeningCustomAppearanceLabel => '外貌特征（可选）';

  @override
  String get playOpeningCustomAppearanceHint => '例如：青衫束发，目光沉静';

  @override
  String get playOpeningSaveNameLabel => '存档名称（可选）';

  @override
  String get playOpeningSaveNameHint => '留空按角色名自动命名';

  @override
  String get playOpeningPreviewSection => '开局预览';

  @override
  String get playOpeningSubmitAction => '创建存档';

  @override
  String get playOpeningAdjustSubmitAction => '确认开局';

  @override
  String get playOpeningRoleRequired => '请选择一位扮演角色';

  @override
  String get playOpeningActionTooltip => '调整开局';

  @override
  String get playIdentitySection => '当前身份';

  @override
  String playIdentityRoleplayTag(String name) {
    return '扮演：$name';
  }

  @override
  String playIdentityCustomTag(String name) {
    return '自建：$name';
  }

  @override
  String get playIdentityCustomUnnamed => '自建角色';

  @override
  String get playOpeningPromptTitle => '尚未选定扮演身份';

  @override
  String get playOpeningPromptBody => '选择世界书角色扮演，或自建角色开局。';

  @override
  String get playOpeningPromptAction => '选择身份';

  @override
  String get webdavTitle => '云端同步';

  @override
  String get webdavEndpoint => 'WebDAV 地址';

  @override
  String get webdavEndpointDesc => '同步内容会自动存放在该地址下的 Yggdrasill 文件夹中。';

  @override
  String get webdavUsername => '用户名';

  @override
  String get webdavPassword => '密码';

  @override
  String get webdavPassphrase => '同步口令';

  @override
  String get webdavShowSecret => '显示输入内容';

  @override
  String get webdavHideSecret => '隐藏输入内容';

  @override
  String get webdavStartup => '启动时自动同步';

  @override
  String get webdavEncryptWorks => '加密作品内容';

  @override
  String get webdavEncryptDesc => '设置和密钥始终加密。开启后，作品正文、世界书和存档也会加密。';

  @override
  String get webdavPassphraseDesc => '在每台设备使用同一口令，才能读取加密内容。';

  @override
  String get webdavTest => '测试连接';

  @override
  String get webdavConnected => '连接成功';

  @override
  String get webdavSyncNow => '立即同步';

  @override
  String get webdavRunning => '正在同步…';

  @override
  String get webdavBackups => '云端备份';

  @override
  String get webdavBackupAction => '备份到云端';

  @override
  String get webdavConvertAction => '转为同步作品';

  @override
  String get webdavBackupsEmpty => '还没有云端备份';

  @override
  String get webdavBackupsDesc => '备份为 ZIP 文件。恢复时会创建一部新作品。';

  @override
  String get webdavBackupConfirmDesc => '云端将保存一份可直接打开的 ZIP 文件，其中包含作品文件和存档。';

  @override
  String get webdavRestoreAction => '恢复';

  @override
  String get webdavLoadingBackups => '正在读取云端备份…';

  @override
  String get webdavRestoring => '正在恢复…';

  @override
  String get webdavNotSynced => '尚未同步';

  @override
  String get webdavConflictDetails => '冲突明细';

  @override
  String get webdavConfigReadFailed => '无法读取云端同步设置';

  @override
  String get webdavConfigSaveFailed => '无法保存云端同步设置';

  @override
  String get webdavNeedEndpoint => '请先填写 WebDAV 地址';

  @override
  String get webdavBadEndpoint => '请输入有效的 WebDAV 地址';

  @override
  String get webdavNeedPassphrase => '请先填写同步口令';

  @override
  String get webdavAuthenticationFailed => '同步口令不匹配，或云端加密文件已损坏。';

  @override
  String get webdavNetworkFailed => '无法连接 WebDAV，请检查地址和网络。';

  @override
  String get webdavRemoteBusy => '云端正在同步，请稍后重试。';

  @override
  String get webdavLocalBusy => '设备正在同步';

  @override
  String get webdavLocalChanged => '设备上的内容已更新，请重新同步。';

  @override
  String get webdavInvalidData => '云端文件无法校验，请检查备份或同步文件。';

  @override
  String get webdavOperationFailed => '操作未完成，请重试';

  @override
  String get webdavMergedConflict => '已合并冲突项';

  @override
  String webdavObjects(int works, int uploaded, int downloaded, int deleted) {
    return '已同步 $works 部作品。上传 $uploaded 项，下载 $downloaded 项，删除 $deleted 项。';
  }

  @override
  String webdavConflictCount(int count) {
    return '发现 $count 项冲突';
  }

  @override
  String webdavLastRun(String time) {
    return '最近同步 $time';
  }

  @override
  String webdavHttpError(String code) {
    return 'WebDAV 返回状态码 $code';
  }

  @override
  String webdavBackupCreated(String name) {
    return '已备份「$name」';
  }

  @override
  String webdavRestored(String title) {
    return '已恢复为「$title」';
  }

  @override
  String webdavConverted(String title) {
    return '已转为同步作品「$title」';
  }

  @override
  String webdavBackupSize(String size) {
    return '$size KB';
  }

  @override
  String get webdavForceUnlockAction => '解除云端锁';

  @override
  String get webdavForceUnlockConfirmTitle => '确认解除云端锁';

  @override
  String get webdavForceUnlockConfirmBody => '请先确认没有其他设备正在同步，再解除旧锁并继续同步。';

  @override
  String get webdavCancelAction => '取消同步';

  @override
  String get webdavCancelling => '正在取消…';

  @override
  String get webdavCancelled => '已取消同步';

  @override
  String get webdavStageConnecting => '正在连接云端…';

  @override
  String get webdavStageSettings => '正在同步设置…';

  @override
  String get webdavStageAgent => '正在同步 Agent 扩展…';

  @override
  String get webdavStageNorms => '正在同步创作规范…';

  @override
  String webdavStageWork(String title) {
    return '正在同步「$title」';
  }

  @override
  String webdavStageWorkCount(String title, int done, int total) {
    return '正在同步「$title」（$done/$total）';
  }

  @override
  String webdavStageWorksParallel(
    String title,
    int active,
    int done,
    int total,
  ) {
    return '正在并行同步「$title」等 $active 部作品（$done/$total）';
  }

  @override
  String get ideUnsavedConfirmTitle => '保存修改';

  @override
  String ideUnsavedConfirmBody(String files) {
    return '当前有未保存的修改（$files），关闭前是否先保存？';
  }

  @override
  String get ideUnsavedDiscardAction => '不保存';

  @override
  String get novelMultiSceneReadonlyNotice =>
      '本章包含多个子场文件，此处仅支持只读浏览，请前往文件列表编辑各子场。';

  @override
  String novelSyncWarningsTitle(int count) {
    return '同步提示（$count 项）';
  }

  @override
  String get novelSyncExtractFailedNotice => '模型返回的内容格式不完整，已重试仍无法整理同步提案，请稍后重试。';

  @override
  String get novelSyncTruncatedNotice =>
      '模型输出达到长度上限被截断，未能完成同步提案整理，请在设置中留空或调大最大输出长度后重试。';

  @override
  String get novelCheckDeepFailedNotice => '模型返回的校对结果格式异常，已重试仍无法解析，请稍后重试。';

  @override
  String get novelCheckDeepTruncatedNotice =>
      '模型输出达到长度上限被截断，校对结果未返回完整，请在设置中留空或调大最大输出长度后重试。';

  @override
  String get novelSaveStatusFailed => '保存失败';

  @override
  String get novelSaveFailedSwitchBlocked => '当前章节保存失败，请先重试保存后再切换章节。';

  @override
  String get playBusySwitchSaveBlocked => '本轮内容仍在生成，请等待完成或停止后再切换存档。';

  @override
  String get settingsAllowEditBuiltinSkills => '允许编辑内置技能';

  @override
  String get settingsAllowEditBuiltinSkillsDesc =>
      '日常规则建议使用 AGENTS.md 或自定义技能。开启后可编辑内置技能，关闭时立即恢复默认内容。';

  @override
  String get agentExtTabSkills => '技能';

  @override
  String get agentExtTabInstructions => '指令';

  @override
  String get agentExtImportAction => '导入';

  @override
  String get agentExtNewSkillAction => '新建';

  @override
  String get agentExtImportFolderAction => '选择文件夹';

  @override
  String get agentExtImportFileAction => '选择文件';

  @override
  String get agentSkillCatCustomTitle => '自定义技能';

  @override
  String get agentSkillCatCustomDesc => '由创作者在应用内新建或导入的自定义技能。';

  @override
  String get agentExtCustomEmpty => '尚未添加自定义技能，可点击新建或导入。';

  @override
  String get agentExtOverriddenBadge => '已修改';

  @override
  String get agentExtOfficialUpdatedBadge => '官方已更新';

  @override
  String get agentExtReadonlyBadge => '只读';

  @override
  String get agentExtOfficialViewBadge => '官方版本';

  @override
  String get agentExtViewOfficialAction => '查看官方版本';

  @override
  String get agentExtBackToEditedAction => '返回已修改版本';

  @override
  String get agentExtResetDefaultAction => '恢复默认';

  @override
  String get agentExtResetConfirmTitle => '恢复默认内容';

  @override
  String get agentExtResetConfirmBody => '将移除该内置技能的本地修改，并恢复为官方默认内容。';

  @override
  String get agentExtDeleteSkillAction => '删除技能';

  @override
  String get agentExtDeleteSkillConfirmTitle => '删除自定义技能';

  @override
  String agentExtDeleteSkillConfirmBody(String name) {
    return '删除后将移除「$name」及其全部参考文档，是否继续？';
  }

  @override
  String get agentExtAddRefAction => '新增参考';

  @override
  String get agentExtDeleteRefAction => '删除参考';

  @override
  String get agentExtRefPathLabel => '参考路径';

  @override
  String get agentExtRefPathHint => '例如：references/guide.md';

  @override
  String get agentExtNewSkillTitle => '新建自定义技能';

  @override
  String get agentExtSkillIdLabel => '技能 ID';

  @override
  String get agentExtSkillIdHint => '小写字母、数字或连字符，不以 ygg- 开头';

  @override
  String get agentExtSkillNameLabel => '显示名称';

  @override
  String get agentExtSkillSummaryLabel => '简短说明';

  @override
  String get agentExtOverwriteOption => '同名时覆盖已有技能';

  @override
  String agentExtImportSummaryToast(String skillId, int files, int skipped) {
    return '已导入「$skillId」（共 $files 份文件，跳过 $skipped 项）';
  }

  @override
  String get agentExtSavedToast => '已保存';

  @override
  String get agentExtResetDoneToast => '已恢复默认内容';

  @override
  String get agentExtDeletedToast => '已删除';

  @override
  String get agentExtReadonlyNotice => '内置技能当前为只读，如需修改可在设置中开启「允许编辑内置技能」。';

  @override
  String get agentExtOfficialUpdatedNotice => '内置官方版本已更新，可查看官方版本或恢复默认。';

  @override
  String get agentExtScopeGlobalTab => '全局指令';

  @override
  String get agentExtScopeProjectTab => '作品指令';

  @override
  String get agentExtGlobalDesc => '对全部作品生效，作为 AI 助手的长期补充指令。';

  @override
  String get agentExtProjectDesc => '仅对当前作品生效，存在冲突时优先于全局指令。';

  @override
  String get agentExtInstructionsHint => '输入补充指令（Markdown 纯文本）…';

  @override
  String agentExtInstructionsSizeMeta(String used, int limit) {
    return '$used KB（上限 $limit KB）';
  }

  @override
  String get agentExtInstructionsTruncateWarn => '当前内容超过 16 KB 上限，对话时超出部分会被截断。';

  @override
  String get agentExtNoProjectNotice => '当前未打开作品，仅可编辑全局指令。';

  @override
  String get ideVisWorldMap => '地图';

  @override
  String get ideCmdOpenWorldMap => '打开地图';

  @override
  String get ideMapWorldRoot => '世界';

  @override
  String get ideMapSpacePrefix => '空间：';

  @override
  String get ideMapFloorPrefix => '高度：';

  @override
  String get ideMapFloorAll => '全部';

  @override
  String get ideMapEditToggle => '编辑位置';

  @override
  String get ideMapMeasureToggle => '测距';

  @override
  String get ideMapEmpty => '当前世界书暂无可展示的地点';

  @override
  String get ideMapAutoLayoutNotice => '当前层含未定位地点，已按结构自动排布，可开启「编辑位置」拖拽保存坐标。';

  @override
  String get ideMapAutoLayoutBadge => '自动排布';

  @override
  String get ideMapPositionedBadge => '已定位';

  @override
  String get ideMapIndependentBadge => '独立空间';

  @override
  String get ideMapMissingParentBadge => '上级缺坐标';

  @override
  String get ideMapActiveNovelBadge => '本章地点';

  @override
  String get ideMapActivePlayBadge => '当前所在';

  @override
  String get ideMapVisitedBadge => '已探索';

  @override
  String get ideMapNorthShort => '北';

  @override
  String ideMapScaleUnitFallback(String value) {
    return '$value 单位';
  }

  @override
  String ideMapNodeStatsBadge(int chars, int events) {
    return '$chars 人 · $events 事件';
  }

  @override
  String ideMapHasChildrenHint(int count) {
    return '含 $count 处下级地点';
  }

  @override
  String ideMapExitToLabel(String name) {
    return '通往 $name';
  }

  @override
  String get ideMapCrossSpaceTag => '跨空间';

  @override
  String get ideMapEnterSublevel => '进入下层';

  @override
  String get ideMapBackToParent => '返回上层';

  @override
  String get ideMapSetNovelLocation => '设为本章地点';

  @override
  String get ideMapSetNovelLocationNotice => '请先在写作视图打开章节，再设置本章地点。';

  @override
  String ideMapSetNovelLocationToast(String name) {
    return '已将本章地点设为「$name」';
  }

  @override
  String get ideMapTravelHere => '前往此地';

  @override
  String ideMapTravelCommand(String name) {
    return '前往 $name';
  }

  @override
  String ideMapTravelPrefilledToast(String command) {
    return '已在扮演输入框填入「$command」';
  }

  @override
  String get ideMapSectionCoords => '空间坐标';

  @override
  String ideMapCoordOffset(String coord) {
    return '相对偏移：$coord';
  }

  @override
  String ideMapCoordGlobal(String coord) {
    return '全局坐标：$coord';
  }

  @override
  String get ideMapCoordUnset => '尚未设置坐标';

  @override
  String get ideMapCoordAxisX => 'X（东正）';

  @override
  String get ideMapCoordAxisY => 'Y（北正）';

  @override
  String get ideMapCoordAxisZ => 'Z（高度）';

  @override
  String get ideMapCoordApplyBtn => '应用坐标';

  @override
  String get ideMapCoordInputHint => '支持数值或已声明单位，如 2 丈';

  @override
  String get ideMapCoordInputNumericHint => '支持纯数字，提交时可初始化空间单位';

  @override
  String get ideMapCoordInvalidError => '坐标格式无效，请输入有限数值或已声明单位。';

  @override
  String get ideMapSectionSlice => '周边概览';

  @override
  String get ideMapSliceLoading => '正在读取周边概览…';

  @override
  String get ideMapSliceEmpty => '暂无周边地点信息';

  @override
  String ideMapSectionDirectChars(int count) {
    return '本地角色（$count）';
  }

  @override
  String ideMapSectionSubChars(int count) {
    return '下级角色（$count）';
  }

  @override
  String ideMapSectionDirectEvents(int count) {
    return '本地事件（$count）';
  }

  @override
  String ideMapSectionSubEvents(int count) {
    return '下级事件（$count）';
  }

  @override
  String ideMapFromChildTag(String name) {
    return '位于 $name';
  }

  @override
  String ideMapSectionSubLocations(int count) {
    return '下级地点（$count）';
  }

  @override
  String get ideMapTimelineAll => '全部';

  @override
  String get ideMapTimelineFilter => '按时间';

  @override
  String ideMapTimelinePointLabel(String label, int count) {
    return '$label · $count 事件';
  }

  @override
  String get ideMapMeasurePromptStart => '点击地图上任意地点作为测距起点。';

  @override
  String ideMapMeasurePromptEnd(String name) {
    return '起点已选「$name」，再点击另一地点查看测距对比。';
  }

  @override
  String get ideMapMeasureTitle => '测距对比';

  @override
  String get ideMapMeasureClear => '清除测距';

  @override
  String get ideMapMeasureStraight => '直线';

  @override
  String get ideMapMeasureRoute => '通道';

  @override
  String get ideMapMeasureUnreachable => '通道不可达';

  @override
  String get ideMapMeasureCrossSpace => '跨独立空间无法直算直线距离';

  @override
  String ideMapMeasureVia(String nodes) {
    return '经由：$nodes';
  }

  @override
  String ideMapMeasureDistancePair(String physical, String effective) {
    return '路程 $physical · 等效 $effective';
  }

  @override
  String get ideMapMeasureLoading => '正在计算距离…';

  @override
  String ideMapDragOffsetPreview(String offset) {
    return '偏移 $offset';
  }

  @override
  String ideMapDragNearestPreview(
    String name,
    String bearing,
    String distance,
  ) {
    return '距「$name」$bearing $distance';
  }

  @override
  String ideMapDragDurationApprox(String mode, String duration, String unit) {
    return '$mode约 $duration $unit';
  }

  @override
  String ideMapDragDurationLessThan(String mode, String unit) {
    return '$mode不足 0.1 $unit';
  }

  @override
  String ideMapSavedCoordToast(String name) {
    return '已更新「$name」坐标';
  }

  @override
  String get ideMapInitSpatialTitle => '初始化空间设定';

  @override
  String get ideMapInitSpatialBody =>
      '当前作品尚未创建空间单位设定，可选择预设生成「设定/空间.yaml」并保存本次坐标，或仅写入纯数字坐标。';

  @override
  String get ideMapPresetAncientTitle => '古风尺度';

  @override
  String get ideMapPresetAncientDesc => '步、丈、里；步行、骑行、行军；官道、山路、水路。';

  @override
  String get ideMapPresetModernTitle => '现代尺度';

  @override
  String get ideMapPresetModernDesc => '米、公里；步行、驾车、高铁；公路、山路、航线。';

  @override
  String get ideMapPresetScifiTitle => '星际尺度';

  @override
  String get ideMapPresetScifiDesc => '天文单位、光年；亚光速、跃迁；航道、星云。';

  @override
  String get ideMapInitSpatialConfirm => '套用预设并保存';

  @override
  String get ideMapInitSpatialNumericOnly => '仅保存纯数字坐标';

  @override
  String ideMapInitSpatialSavedToast(String name) {
    return '已创建空间设定并保存「$name」坐标';
  }

  @override
  String get ideMapPresentHereTag => '在场';

  @override
  String get ideMapDetailsCollapse => '收起信息';

  @override
  String get ideMapDetailsExpand => '展开信息';

  @override
  String get ideMapBearingEast => '正东';

  @override
  String get ideMapBearingNortheast => '东北';

  @override
  String get ideMapBearingNorth => '正北';

  @override
  String get ideMapBearingNorthwest => '西北';

  @override
  String get ideMapBearingWest => '正西';

  @override
  String get ideMapBearingSouthwest => '西南';

  @override
  String get ideMapBearingSouth => '正南';

  @override
  String get ideMapBearingSoutheast => '东南';

  @override
  String get ideMapBearingSame => '同点';

  @override
  String get ideExplorerSectionMaps => '地图';

  @override
  String get ideExplorerBitmapMapNotice => '请在地图视图查看或校准此底图';

  @override
  String get agentToolNameMapTree => '查看地图结构';

  @override
  String get agentToolNameMapDistance => '计算地点距离';

  @override
  String get agentToolNameMapSlice => '查看周边地点';

  @override
  String get agentToolNameMapCanvas => '读取地图坐标';

  @override
  String get agentToolNameMapSaveBasemap => '保存 SVG 底图';

  @override
  String get ideMapBasemapTooltip => '底图管理';

  @override
  String get ideMapBasemapImport => '导入底图';

  @override
  String get ideMapBasemapChooseExisting => '选用已有底图';

  @override
  String get ideMapBasemapCalibrate => '校准底图';

  @override
  String get ideMapBasemapShow => '显示底图';

  @override
  String get ideMapBasemapHide => '隐藏底图';

  @override
  String get ideMapBasemapOpacityLabel => '底图透明度';

  @override
  String get ideMapBasemapRemove => '移除底图';

  @override
  String get ideMapBasemapDrawWithAgent => '用助手绘制底图';

  @override
  String get ideMapBasemapExistingEmpty => '当前地图目录暂无可用底图';

  @override
  String get ideMapBasemapImportTitle => '选择底图文件';

  @override
  String ideMapBasemapImportedToast(String file) {
    return '已导入底图「$file」';
  }

  @override
  String ideMapBasemapSavedToast(String file) {
    return '已保存底图「$file」';
  }

  @override
  String get ideMapBasemapRemovedToast => '已解除当前层底图绑定';

  @override
  String ideMapBasemapErrorMissing(String file) {
    return '当前层底图文件缺失「$file」，请重新导入或移除绑定。';
  }

  @override
  String ideMapBasemapErrorInvalid(String file, String reason) {
    return '当前层底图「$file」无法加载：$reason';
  }

  @override
  String get ideMapBasemapSvgUnsafeReason => '不符合静态 SVG 规范';

  @override
  String get ideMapBasemapDecodeFailedReason => '图片解码失败';

  @override
  String get ideMapBasemapDismissNotice => '关闭提示';

  @override
  String get ideMapBasemapAgentPromptWorld =>
      '请为当前作品的世界根层绘制一张静态 SVG 地形底图。请先调用 ygg_map_canvas 获取物理范围、viewBox 与地点像素坐标，再调用 ygg_map_save_svg_basemap 保存并绑定底图。';

  @override
  String ideMapBasemapAgentPromptLayer(String layer, String layerId) {
    return '请为「$layer」层绘制一张静态 SVG 底图。请先调用 ygg_map_canvas 查询父地点「$layerId」的物理范围、viewBox 与子地点像素坐标，再调用 ygg_map_save_svg_basemap 保存并绑定底图。';
  }

  @override
  String get ideMapBasemapAgentPrefilledToast => '已在 AI 助手填入绘图请求，可补充画风后发送';

  @override
  String get ideMapCalibTitle => '底图校准';

  @override
  String get ideMapCalibModeTwoPoints => '两点校准';

  @override
  String get ideMapCalibModeRuler => '标尺校准';

  @override
  String get ideMapCalibModeManual => '手动范围';

  @override
  String get ideMapCalibAnchorOne => '锚点 1';

  @override
  String get ideMapCalibAnchorTwo => '锚点 2';

  @override
  String get ideMapCalibPointOne => '起点';

  @override
  String get ideMapCalibPointTwo => '终点';

  @override
  String get ideMapCalibSelectLocation => '绑定地点：';

  @override
  String get ideMapCalibCustomCoord => '手填坐标';

  @override
  String get ideMapCalibTapImageHint => '在预览底图上依次点击标定两个参考点。';

  @override
  String get ideMapCalibRulerHint => '在预览底图上点选两点，再填写已知物理距离。';

  @override
  String get ideMapCalibManualHint => '填写当前层底图四边物理坐标，须满足西小于东、南小于北。';

  @override
  String get ideMapCalibRulerDistanceLabel => '已知距离';

  @override
  String get ideMapCalibRulerDistanceHint => '例如：100 里';

  @override
  String get ideMapCalibCenterXLabel => '图心 X';

  @override
  String get ideMapCalibCenterYLabel => '图心 Y';

  @override
  String get ideMapCalibWestLabel => '西边界';

  @override
  String get ideMapCalibSouthLabel => '南边界';

  @override
  String get ideMapCalibEastLabel => '东边界';

  @override
  String get ideMapCalibNorthLabel => '北边界';

  @override
  String ideMapCalibPreviewBounds(String bounds) {
    return '反算范围：$bounds';
  }

  @override
  String ideMapCalibFitError(String error) {
    return '拟合误差：$error';
  }

  @override
  String ideMapCalibPixelPos(String x, String y) {
    return '像素：$x, $y';
  }

  @override
  String get ideMapCalibPickPointPrompt => '点击底图选取';

  @override
  String get ideMapCalibSaveAction => '保存底图';

  @override
  String get ideMapCalibInvalidBounds => '请填写有效范围，并保证西小于东、南小于北。';

  @override
  String get ideMapCalibNeedTwoPoints => '请先在底图上标定两个参考点并填写对应坐标。';

  @override
  String get ideMapCalibNeedRuler => '请先在底图上标定标尺两端并填写正数距离。';

  @override
  String get ideMapCalibExistingTitle => '选用已有底图';

  @override
  String ideMapCalibFileLabel(String file) {
    return '底图文件：$file';
  }

  @override
  String get ideExplorerSectionNorms => '规范';

  @override
  String get normsManageTitle => '预设管理';

  @override
  String get normsManageAction => '管理预设';

  @override
  String get normsCategoryText => '文本规范';

  @override
  String get normsCategoryStyle => '文风';

  @override
  String get normsCategoryNarrator => '旁白';

  @override
  String get normsProjectDefaultsTitle => '作品默认';

  @override
  String get normsScopeBuiltin => '内置';

  @override
  String get normsScopeGlobal => '全局';

  @override
  String get normsScopeProject => '作品';

  @override
  String get normsBindingFollow => '跟随作品默认';

  @override
  String normsBindingFollowWithCurrent(String current) {
    return '跟随作品默认（当前：$current）';
  }

  @override
  String get normsBindingOff => '关闭';

  @override
  String get normsBindingBuiltin => '内置默认';

  @override
  String get normsBindingUnset => '不限定';

  @override
  String get normsActionNew => '新建';

  @override
  String get normsActionCopyBuiltin => '复制底稿';

  @override
  String get normsActionEdit => '编辑';

  @override
  String get normsActionDelete => '删除';

  @override
  String get normsActionSave => '保存';

  @override
  String get normsFieldName => '预设名称';

  @override
  String get normsFieldNameHint => '例如：短句白描';

  @override
  String get normsFieldScope => '保存范围';

  @override
  String get normsFieldTitle => '标题';

  @override
  String get normsFieldSummary => '简介';

  @override
  String get normsFieldPov => '人称';

  @override
  String get normsFieldLength => '单轮篇幅';

  @override
  String get normsFieldNarratorName => '称呼';

  @override
  String get normsFieldNarratorRole => '身份';

  @override
  String get normsFieldNarratorTraits => '性格立场';

  @override
  String get normsFieldNarratorVoice => '口吻';

  @override
  String get normsFieldBody => '正文';

  @override
  String get normsFieldBodyHint => '使用纯文本 Markdown 编写规则。';

  @override
  String get normsDeleteConfirmTitle => '删除预设';

  @override
  String normsDeleteConfirmBody(String name) {
    return '确定删除「$name」？引用该预设的作品默认项会自动重置。';
  }

  @override
  String get normsReadonlyHint => '内置预设只读，可复制底稿后修改。';

  @override
  String get normsNameRequired => '请输入预设名称';

  @override
  String get normsSavedNotice => '预设已保存';

  @override
  String get normsDeletedNotice => '预设已删除';

  @override
  String get normsProjectDefaultSaved => '作品默认已更新';

  @override
  String get normsProjectUnavailable => '当前未打开作品，仅可管理全局预设。';

  @override
  String get normsMissingPresetBadge => '未找到';

  @override
  String get normsEmptyCategory => '暂无预设';

  @override
  String get playPrefsTooltip => '偏好';

  @override
  String get playPrefsSheetTitle => '扮演偏好';

  @override
  String get playPrefsSectionTextNorms => '文本规范';

  @override
  String get playPrefsCustomNormsLabel => '补充要求';

  @override
  String get playPrefsCustomNormsHint => '可选，追加到当前文本规范之后';

  @override
  String get playPrefsSectionStyle => '文风';

  @override
  String get playPrefsStyleModeOff => '不启用';

  @override
  String get playPrefsStyleCustomOnly => '仅使用补充说明';

  @override
  String get playPrefsStylePresetLabel => '文风预设';

  @override
  String get playPrefsStyleCustomLabel => '补充说明';

  @override
  String get playPrefsStylePovLabel => '人称';

  @override
  String get playPrefsStylePovHint => '例如：第三人称';

  @override
  String get playPrefsStyleLengthLabel => '单轮篇幅';

  @override
  String get playPrefsStyleLengthHint => '例如：约 600 字';

  @override
  String get playPrefsSectionNarrator => '旁白角色';

  @override
  String get playPrefsNarratorEnable => '启用旁白角色';

  @override
  String get playPrefsNarratorPresetLabel => '旁白预设';

  @override
  String get playPrefsNarratorNone => '不选用预设';

  @override
  String get playPrefsLivingTitle => '允许动态新增设定';

  @override
  String get playPrefsLivingDesc => '开启后，后台状态更新可提出新人物、新地点或新装备供你确认。';

  @override
  String get playPrefsTurnOptionsTitle => '显示结尾行动选项';

  @override
  String get playPrefsTurnOptionsDesc => '开启后，将结尾编号参考拆分为可点选按钮，不会写入正文。';

  @override
  String get playPrefsOpenGlobalSettings => '全局设置';

  @override
  String get playPrefsOpeningFoldTitle => '扮演偏好';

  @override
  String get playPrefsOpeningFoldHint => '可选配置';

  @override
  String playPrefsSaveFailed(String error) {
    return '保存偏好失败：$error';
  }

  @override
  String get playTurnOptionsStripLabel => '行动参考';

  @override
  String get novelPrefsTooltip => '写作偏好';

  @override
  String get novelPrefsSheetTitle => '写作偏好';

  @override
  String novelPrefsStorylineTitle(String title) {
    return '当前故事线（$title）';
  }

  @override
  String get novelNormsTextLabel => '文本规范';

  @override
  String get novelNormsStyleLabel => '文风预设';

  @override
  String novelNormsEffectiveSummary(String textNorms, String style) {
    return '当前生效：$textNorms · $style';
  }

  @override
  String novelNormsSaveFailed(String error) {
    return '更新规范失败：$error';
  }

  @override
  String get normsImportStAction => '导入酒馆预设';

  @override
  String get stImportStepPick => '挑选条目';

  @override
  String get stImportStepConvert => '转换保存';

  @override
  String get stImportPickFileBtn => '选择 JSON 文件';

  @override
  String get stImportRepickFileBtn => '重选文件';

  @override
  String get stImportEmptyTitle => '导入 SillyTavern 预设';

  @override
  String get stImportEmptyBody =>
      '支持导入 16 MB 以内的预设 JSON 文件，自动清理扩展脚本、转换宏变量并过滤无效占位项。';

  @override
  String get stImportParsingNotice => '正在解析预设…';

  @override
  String stImportFileLabel(String name) {
    return '已选文件：$name';
  }

  @override
  String stImportSummaryLine(int enabled, int disabled, int filtered) {
    return '启用 $enabled · 未启用 $disabled · 已过滤 $filtered';
  }

  @override
  String stImportUnwrappedVarsBadge(int count) {
    return '解包 $count 项变量';
  }

  @override
  String stImportExtensionsStripped(String size) {
    return '已剥离扩展 $size';
  }

  @override
  String stImportExtensionsStrippedRegex(String size, int count) {
    return '已剥离扩展 $size（含 $count 条正则）';
  }

  @override
  String get stImportSamplingLabel => '采样参考';

  @override
  String get stImportHintPlayRule => '扮演规则';

  @override
  String get stImportHintShell => '酒馆外壳';

  @override
  String get stImportFlagMacros => '宏';

  @override
  String get stImportFlagEjs => 'EJS';

  @override
  String get stImportFlagHtml => 'HTML';

  @override
  String get stImportFlagCot => '思维链';

  @override
  String get stImportFlagJailbreak => '破甲';

  @override
  String get stImportNoiseMarker => '占位标记';

  @override
  String get stImportNoiseSeparator => '空行分隔';

  @override
  String get stImportNoiseVarReset => '变量清零';

  @override
  String get stImportNoiseRandom => '随机噪声';

  @override
  String get stImportNoiseXml => '纯标签壳';

  @override
  String get stImportNoiseSlotWrapper => '槽位壳';

  @override
  String get stImportNoisePrefillStub => '回复桩';

  @override
  String stImportShellSkippedNotice(int count) {
    return '已默认跳过 $count 条酒馆外壳条目，可按需手动勾选。';
  }

  @override
  String get stImportConflictTitle => '互斥提示';

  @override
  String stImportConflictAgency(String names) {
    return '抢话规则冲突：$names';
  }

  @override
  String stImportConflictPov(String values, String names) {
    return '人称冲突（$values）：$names';
  }

  @override
  String stImportConflictLength(String values, String names) {
    return '篇幅冲突（$values）：$names';
  }

  @override
  String stImportConflictMultiStyle(String names) {
    return '单文件含多套文风：$names';
  }

  @override
  String get stImportOfflineSplitTab => '按分类拆分';

  @override
  String get stImportOfflineSingleTab => '合并单文件';

  @override
  String get stImportOfflineSplitEmptyNotice => '当前选择未生成可用预设，请返回调整条目。';

  @override
  String stImportDisabledSection(int count) {
    return '未启用可选条目（$count）';
  }

  @override
  String stImportFilteredSection(int count) {
    return '已过滤噪声（$count）';
  }

  @override
  String stImportCharCount(int count) {
    return '$count 字';
  }

  @override
  String stImportSelectedCount(int count) {
    return '已选 $count 条';
  }

  @override
  String get stImportNextBtn => '下一步';

  @override
  String get stImportBackBtn => '返回挑选';

  @override
  String get stImportModeAi => 'AI 整理';

  @override
  String get stImportModeOffline => '直接合并';

  @override
  String get stImportAiUnconfiguredBody =>
      '尚未配置主力模型，无法发起 AI 整理。可先前往设置配置模型，或改用直接合并。';

  @override
  String get stImportSwitchOfflineBtn => '改用直接合并';

  @override
  String get stImportAiGoalLabel => '整理偏好';

  @override
  String get stImportAiGoalHint => '可选，例如：保留去 AI 味规则，偏冷峻短句';

  @override
  String get stImportAiStartBtn => '开始整理';

  @override
  String get stImportAiStopBtn => '停止';

  @override
  String get stImportAiStreamingNotice => '正在接收整理结果…';

  @override
  String stImportAiFailedNotice(String detail) {
    return '整理失败：$detail';
  }

  @override
  String get stImportAiEmptyModelReplyNotice => '模型未返回可用内容，请重试。';

  @override
  String get stImportDraftEnable => '启用';

  @override
  String get stImportDroppedNotesTitle => '已剔除项';

  @override
  String get stImportSetProjectDefault => '设为当前作品默认';

  @override
  String get stImportSaveDraftsBtn => '保存选中预设';

  @override
  String get stImportSaveOfflineBtn => '保存预设';

  @override
  String get stImportOfflineCategoryLabel => '目标分类';

  @override
  String get stImportOfflinePreviewBtn => '生成预览';

  @override
  String get stImportSavingNotice => '正在保存…';

  @override
  String get stImportNoDraftSelectedNotice => '请至少启用一条预设草稿。';

  @override
  String stImportReadFileFailed(String detail) {
    return '读取预设文件失败：$detail';
  }

  @override
  String get stImportPickUnsupportedNotice => '未获取到有效文件内容。';

  @override
  String get stImportNeedEntriesNotice => '请先选择至少一条预设条目。';

  @override
  String stImportSaveErrorNotice(String detail) {
    return '保存失败：$detail';
  }

  @override
  String get stImportExpandPreview => '展开预览';

  @override
  String get stImportCollapsePreview => '收起预览';

  @override
  String stImportAiDefaultModelBadge(String model) {
    return '当前模型：$model';
  }

  @override
  String get stImportGlobalOnlyHint => '当前未打开作品，保存范围已锁定为全局。';

  @override
  String get settingsBackendApi => 'API 接口';

  @override
  String get settingsBackendCli => '本机 CLI';

  @override
  String get settingsCliPrimaryLead => '使用本机已登录的 CLI 工具；未开启独立后台模型时默认复用主力模型。';

  @override
  String get settingsCliPresetLabel => 'CLI 工具';

  @override
  String get settingsCliPresetCustom => '自定义命令';

  @override
  String get settingsCliPresetDetected => '已检测';

  @override
  String get settingsCliPresetMissing => '未安装';

  @override
  String get settingsCliAdapterLabel => '协议';

  @override
  String get settingsCliAdapterAcp => 'ACP';

  @override
  String get settingsCliAdapterCodex => 'Codex';

  @override
  String get settingsCliCommandLabel => '可执行路径';

  @override
  String get settingsCliCommandHint => '例如：/usr/local/bin/my-agent';

  @override
  String get settingsCliArgsLabel => '启动参数';

  @override
  String get settingsCliArgsHint => '可选，多个参数用空格分隔';

  @override
  String get settingsCliModelHint => '留空则跟随 CLI 默认';

  @override
  String get settingsCliModelDefault => '默认模型';

  @override
  String get settingsCliEmptyModelOption => '跟随默认';

  @override
  String get settingsCliRefreshModelsTooltip => '刷新可用模型';

  @override
  String get settingsCliThoughtLabel => '思考强度';

  @override
  String get settingsCliThoughtDefault => '默认';

  @override
  String get settingsCliPermissionLabel => '执行权限';

  @override
  String get settingsSectionCreative => '创作偏好';

  @override
  String get settingsCreativeInteractionTitle => '扮演交互';

  @override
  String get settingsAutoApproveGrowthTitle => '自动通过设定变更';

  @override
  String get settingsAutoApproveGrowthDesc =>
      '开启后，本轮新增的角色、地点、装备或事件变更会自动生效，仍可随时修改或丢弃。';

  @override
  String get settingsGlobalNormsTitle => '全局默认规范';

  @override
  String get settingsGlobalNormsLead => '未单独设置规范的作品会继承这里的默认文本规范与文风。';

  @override
  String settingsGlobalNormsSaveFailed(String error) {
    return '保存默认规范失败：$error';
  }

  @override
  String get settingsCliProxyLabel => '代理模式';

  @override
  String get settingsCliProxyFollow => '跟随系统';

  @override
  String get settingsCliProxyCustom => '指定代理';

  @override
  String get settingsCliProxyDirect => '直连';

  @override
  String get settingsCliProxyUrlLabel => '代理地址';

  @override
  String get settingsCliProxyUrlHint => 'http://127.0.0.1:7890';

  @override
  String settingsCliTestPassed(int ms, int count) {
    return '连接成功（$ms 毫秒，可用模型 $count 个）';
  }

  @override
  String settingsCliTestFailed(String detail) {
    return '连接失败：$detail';
  }

  @override
  String get settingsSectionMcp => '外部 MCP 服务';

  @override
  String get settingsMcpLead => '供外部客户端接入世界树工具，可按需开启只读模式。';

  @override
  String get settingsMcpReadOnly => '只读模式';

  @override
  String get settingsMcpReadOnlyDesc => '开启后仅开放查询工具，隐藏所有写入操作。';

  @override
  String get settingsMcpCopyBtn => '复制 MCP 配置';

  @override
  String get settingsMcpCopiedToast => '已复制 MCP 配置至剪贴板';

  @override
  String get settingsMcpSourceBundled => '内置';

  @override
  String get settingsMcpSourceCli => 'ygg 命令';

  @override
  String settingsMcpLoadFailed(String detail) {
    return '读取 MCP 配置失败：$detail';
  }

  @override
  String get agentNewSessionTooltip => '新建会话';

  @override
  String get agentSessionsBtn => '历史会话';

  @override
  String get agentSessionsSheetTitle => '历史会话';

  @override
  String get agentSessionsSearchHint => '搜索标题或对话正文…';

  @override
  String get agentSessionsFilterAll => '全部';

  @override
  String get agentSessionsFilterApi => 'API';

  @override
  String get agentSessionsFilterCli => '本机 CLI';

  @override
  String get agentSessionsEmpty => '暂无历史会话';

  @override
  String agentSessionsTurnCount(int count) {
    return '$count 轮';
  }

  @override
  String get agentSessionsRunningBadge => '运行中';

  @override
  String get agentSessionsRenameTooltip => '重命名';

  @override
  String get agentSessionsRenameLabel => '会话标题';

  @override
  String get agentSessionsDeleteTooltip => '删除会话';

  @override
  String get agentSessionsDeleteRunningTooltip => '运行中暂不可删除';

  @override
  String get agentSessionsDeleteTitle => '删除会话？';

  @override
  String agentSessionsDeleteBody(String title) {
    return '确认删除「$title」？此操作不可撤回。';
  }

  @override
  String get agentSessionsDeleteSnapshotsLabel => '同步清理关联改动记录';

  @override
  String get agentSessionsClearFinishedBtn => '清理已结束';

  @override
  String get agentSessionsClearFinishedTitle => '清理已结束会话？';

  @override
  String get agentSessionsClearFinishedBody => '将移除当前作品下全部未在运行的会话记录。';

  @override
  String agentSessionsClearedToast(int count) {
    return '已清理 $count 条会话';
  }

  @override
  String agentSessionsSkippedRunningToast(int count) {
    return '已跳过 $count 条运行中会话';
  }

  @override
  String get agentBackendApiShort => 'API';

  @override
  String get agentBackendCliShort => 'CLI';

  @override
  String get agentPermissionTooltip => '权限档位';

  @override
  String get agentPermissionAutoApprove => '自动允许';

  @override
  String get agentPermissionInteractive => '每次询问';

  @override
  String get agentPermissionReadOnly => '只读';

  @override
  String get agentThoughtHeader => '思考过程';

  @override
  String get agentApprovalTitle => '权限确认';

  @override
  String agentApprovalResolvedTag(String choice) {
    return '已处理：$choice';
  }

  @override
  String get agentApprovalAllowOnce => '允许一次';

  @override
  String get agentApprovalAllowAlways => '本会话允许';

  @override
  String get agentApprovalReject => '拒绝';

  @override
  String agentApprovalFailedToast(String detail) {
    return '提交审批结果失败：$detail';
  }

  @override
  String get agentUserInputTitle => '等待选择';

  @override
  String get agentUserInputOptionalTag => '选填';

  @override
  String get agentUserInputOtherOption => '其他';

  @override
  String get agentUserInputOtherHint => '输入自定义内容';

  @override
  String get agentUserInputInputHint => '输入回答';

  @override
  String get agentUserInputBooleanYes => '是';

  @override
  String get agentUserInputBooleanNo => '否';

  @override
  String get agentUserInputSubmitBtn => '提交';

  @override
  String get agentUserInputSkipBtn => '跳过';

  @override
  String get agentUserInputSubmittedTag => '已提交';

  @override
  String get agentUserInputSkippedTag => '已跳过';

  @override
  String get agentUserInputSecretMasked => '已隐藏';

  @override
  String get agentUserInputShowSecretTooltip => '显示内容';

  @override
  String get agentUserInputHideSecretTooltip => '隐藏内容';

  @override
  String agentUserInputRangeHint(int min, int max) {
    return '请选择 $min 至 $max 项';
  }

  @override
  String agentUserInputMinHint(int min) {
    return '至少选择 $min 项';
  }

  @override
  String agentUserInputMaxHint(int max) {
    return '最多选择 $max 项';
  }

  @override
  String get agentUserInputErrRequired => '请填写此项';

  @override
  String get agentUserInputErrOtherEmpty => '请填写自定义内容';

  @override
  String agentUserInputErrTooFew(int min) {
    return '至少选择 $min 项';
  }

  @override
  String agentUserInputErrTooMany(int max) {
    return '最多选择 $max 项';
  }

  @override
  String get agentUserInputErrInvalidInt => '请输入整数';

  @override
  String get agentUserInputErrInvalidNum => '请输入有效数值';

  @override
  String get agentUserInputErrInvalidOption => '请选择有效选项';

  @override
  String agentUserInputFailedToast(String detail) {
    return '提交回答失败：$detail';
  }

  @override
  String get agentCliNotConfiguredBody => '请在设置中选择本机 CLI 预设或填写自定义命令路径。';

  @override
  String get markdownCopyCodeTooltip => '复制代码';

  @override
  String get markdownCodeCopiedTooltip => '已复制';

  @override
  String get menuEditCut => '剪切';

  @override
  String get menuEditCopy => '复制';

  @override
  String get menuEditPaste => '粘贴';

  @override
  String get menuEditSelectAll => '全选';

  @override
  String get agentCopyReplyTooltip => '复制回复';

  @override
  String get ideExplorerSectionAuthorNotes => '作者资料';

  @override
  String get ideExplorerSectionSourceMaterials => '来源资料';

  @override
  String get ideActionRevealFolder => '打开所在文件夹';

  @override
  String get ideActionImportSources => '导入来源资料';

  @override
  String get ideImportSourcesDialogTitle => '选择来源资料文件';

  @override
  String ideToastImportedSources(int count) {
    return '已导入来源资料至当前作品（共 $count 个文件）';
  }

  @override
  String get libraryNewStorageNote =>
      '未指定本地目录时，作品保存在应用数据目录中；创建后可随时点击「打开所在文件夹」或「导入来源资料」放入文件。';

  @override
  String get ideActionImportNewWork => '导入新作品…';

  @override
  String get cardImportDialogTitle => '导入角色卡';

  @override
  String cardImportCardSubtitle(String title) {
    return '待导入角色卡：「$title」';
  }

  @override
  String cardImportNoticeBoth(int saves, int conflicts) {
    return '当前作品已有 $saves 个存档，存在 $conflicts 项同名冲突。';
  }

  @override
  String cardImportNoticeSaves(int saves) {
    return '当前作品已有 $saves 个存档，继续写入可能影响既有进度。';
  }

  @override
  String cardImportNoticeConflicts(int conflicts) {
    return '检测到 $conflicts 项同名冲突，请确认处理方式。';
  }

  @override
  String get cardImportIncomingSection => '待导入内容';

  @override
  String cardImportConflictsSection(int count) {
    return '同名冲突（$count）';
  }

  @override
  String get cardImportEmptyIncoming => '未检测到新增内容';

  @override
  String cardImportCountRoles(int count) {
    return '角色 $count';
  }

  @override
  String cardImportCountEntries(int count) {
    return '条目 $count';
  }

  @override
  String cardImportCountSettings(int count) {
    return '设定 $count';
  }

  @override
  String cardImportCountPresets(int count) {
    return '预设 $count';
  }

  @override
  String get cardImportGroupRoles => '角色';

  @override
  String get cardImportGroupEntries => '条目';

  @override
  String get cardImportGroupSettings => '设定';

  @override
  String get cardImportGroupPresets => '规范预设';

  @override
  String get cardImportModeNewWorkTitle => '新建独立作品';

  @override
  String get cardImportModeNewWorkDesc => '作为新作品创建并切换打开，当前作品保持不变。';

  @override
  String get cardImportModeMergeTitle => '并入当前作品';

  @override
  String get cardImportModeMergeDesc => '保留当前卡面、基础设定与存档，仅合入新增内容。';

  @override
  String get cardImportConflictSkip => '跳过同名项';

  @override
  String get cardImportConflictRename => '加后缀共存';

  @override
  String get cardImportModeOverwriteTitle => '覆盖同名内容';

  @override
  String get cardImportModeOverwriteDesc => '替换列出的同名角色或设定，可能影响已有存档。';

  @override
  String get cardImportConfirmNewWork => '新建作品';

  @override
  String get cardImportConfirmMerge => '确认并入';

  @override
  String get cardImportConfirmOverwrite => '确认覆盖';

  @override
  String cardImportToastMergedSkip(String title, int written, int skipped) {
    return '已并入「$title」：写入 $written 项，跳过 $skipped 项';
  }

  @override
  String cardImportToastMergedRename(String title, int written, int renamed) {
    return '已并入「$title」：写入 $written 项，改名 $renamed 项';
  }

  @override
  String cardImportToastOverwritten(
    String title,
    int written,
    int overwritten,
  ) {
    return '已导入「$title」：写入 $written 项，覆盖 $overwritten 项';
  }
}
