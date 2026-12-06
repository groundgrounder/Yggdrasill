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
}
