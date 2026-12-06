import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/intl.dart' as intl;

import 'app_localizations_zh.dart';

// ignore_for_file: type=lint

/// Callers can lookup localized strings with an instance of AppLocalizations
/// returned by `AppLocalizations.of(context)`.
///
/// Applications need to include `AppLocalizations.delegate()` in their app's
/// `localizationDelegates` list, and the locales they support in the app's
/// `supportedLocales` list. For example:
///
/// ```dart
/// import 'l10n/app_localizations.dart';
///
/// return MaterialApp(
///   localizationsDelegates: AppLocalizations.localizationsDelegates,
///   supportedLocales: AppLocalizations.supportedLocales,
///   home: MyApplicationHome(),
/// );
/// ```
///
/// ## Update pubspec.yaml
///
/// Please make sure to update your pubspec.yaml to include the following
/// packages:
///
/// ```yaml
/// dependencies:
///   # Internationalization support.
///   flutter_localizations:
///     sdk: flutter
///   intl: any # Use the pinned version from flutter_localizations
///
///   # Rest of dependencies
/// ```
///
/// ## iOS Applications
///
/// iOS applications define key application metadata, including supported
/// locales, in an Info.plist file that is built into the application bundle.
/// To configure the locales supported by your app, you’ll need to edit this
/// file.
///
/// First, open your project’s ios/Runner.xcworkspace Xcode workspace file.
/// Then, in the Project Navigator, open the Info.plist file under the Runner
/// project’s Runner folder.
///
/// Next, select the Information Property List item, select Add Item from the
/// Editor menu, then select Localizations from the pop-up menu.
///
/// Select and expand the newly-created Localizations item then, for each
/// locale your application supports, add a new item and select the locale
/// you wish to add from the pop-up menu in the Value field. This list should
/// be consistent with the languages listed in the AppLocalizations.supportedLocales
/// property.
abstract class AppLocalizations {
  AppLocalizations(String locale)
    : localeName = intl.Intl.canonicalizedLocale(locale.toString());

  final String localeName;

  static AppLocalizations? of(BuildContext context) {
    return Localizations.of<AppLocalizations>(context, AppLocalizations);
  }

  static const LocalizationsDelegate<AppLocalizations> delegate =
      _AppLocalizationsDelegate();

  /// A list of this localizations delegate along with the default localizations
  /// delegates.
  ///
  /// Returns a list of localizations delegates containing this delegate along with
  /// GlobalMaterialLocalizations.delegate, GlobalCupertinoLocalizations.delegate,
  /// and GlobalWidgetsLocalizations.delegate.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates =
      <LocalizationsDelegate<dynamic>>[
        delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
      ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[Locale('zh')];

  /// No description provided for @appTitle.
  ///
  /// In zh, this message translates to:
  /// **'Yggdrasill · 世界树'**
  String get appTitle;

  /// No description provided for @bootstrapSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'v1.0.0 原生引擎底座诊断台'**
  String get bootstrapSubtitle;

  /// No description provided for @bootstrapEditionBadge.
  ///
  /// In zh, this message translates to:
  /// **'底座贯通'**
  String get bootstrapEditionBadge;

  /// No description provided for @themeSwitchToDark.
  ///
  /// In zh, this message translates to:
  /// **'切换深炭暗色'**
  String get themeSwitchToDark;

  /// No description provided for @themeSwitchToLight.
  ///
  /// In zh, this message translates to:
  /// **'切换暖纸亮色'**
  String get themeSwitchToLight;

  /// No description provided for @themeLabelLight.
  ///
  /// In zh, this message translates to:
  /// **'暖纸亮色'**
  String get themeLabelLight;

  /// No description provided for @themeLabelDark.
  ///
  /// In zh, this message translates to:
  /// **'深炭暗色'**
  String get themeLabelDark;

  /// No description provided for @themeLabelSystem.
  ///
  /// In zh, this message translates to:
  /// **'跟随系统'**
  String get themeLabelSystem;

  /// No description provided for @engineCardTitle.
  ///
  /// In zh, this message translates to:
  /// **'内核与运行时状态'**
  String get engineCardTitle;

  /// No description provided for @engineCardSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'单源纯 JS 内核经 Rust QuickJS 原样加载'**
  String get engineCardSubtitle;

  /// No description provided for @engineStatusReady.
  ///
  /// In zh, this message translates to:
  /// **'QuickJS 已就绪'**
  String get engineStatusReady;

  /// No description provided for @engineStatusLoading.
  ///
  /// In zh, this message translates to:
  /// **'正在唤醒 Rust 内核…'**
  String get engineStatusLoading;

  /// No description provided for @engineStatusError.
  ///
  /// In zh, this message translates to:
  /// **'内核加载异常'**
  String get engineStatusError;

  /// No description provided for @engineMetricVersion.
  ///
  /// In zh, this message translates to:
  /// **'内核版本'**
  String get engineMetricVersion;

  /// No description provided for @engineMetricRuntime.
  ///
  /// In zh, this message translates to:
  /// **'运行时'**
  String get engineMetricRuntime;

  /// No description provided for @engineMetricRuntimeValue.
  ///
  /// In zh, this message translates to:
  /// **'Rust · rquickjs + rustls'**
  String get engineMetricRuntimeValue;

  /// No description provided for @engineMetricBundleSize.
  ///
  /// In zh, this message translates to:
  /// **'内嵌产物体积'**
  String get engineMetricBundleSize;

  /// No description provided for @engineMetricFingerprint.
  ///
  /// In zh, this message translates to:
  /// **'纯 JS 产物指纹'**
  String get engineMetricFingerprint;

  /// No description provided for @engineRetryAction.
  ///
  /// In zh, this message translates to:
  /// **'重新读取状态'**
  String get engineRetryAction;

  /// No description provided for @selfCheckSectionTitle.
  ///
  /// In zh, this message translates to:
  /// **'端到端链路自检'**
  String get selfCheckSectionTitle;

  /// No description provided for @selfCheckSectionLead.
  ///
  /// In zh, this message translates to:
  /// **'点击下方按钮，将经由 Dart → Rust (FRB) → QuickJS (core/pure.mjs) 依次执行沙盒世界开局、上下文确定性构建与世界书全量检查。'**
  String get selfCheckSectionLead;

  /// No description provided for @selfCheckRunAction.
  ///
  /// In zh, this message translates to:
  /// **'运行一键自检'**
  String get selfCheckRunAction;

  /// No description provided for @selfCheckRunningAction.
  ///
  /// In zh, this message translates to:
  /// **'自检执行中…'**
  String get selfCheckRunningAction;

  /// No description provided for @selfCheckEmptyTitle.
  ///
  /// In zh, this message translates to:
  /// **'尚未运行端到端自检'**
  String get selfCheckEmptyTitle;

  /// No description provided for @selfCheckEmptyBody.
  ///
  /// In zh, this message translates to:
  /// **'运行后将展示各阶段确定性耗时、世界书校验计数与上下文渲染预览。'**
  String get selfCheckEmptyBody;

  /// No description provided for @selfCheckErrorTitle.
  ///
  /// In zh, this message translates to:
  /// **'自检执行未通过'**
  String get selfCheckErrorTitle;

  /// No description provided for @selfCheckSummaryPassed.
  ///
  /// In zh, this message translates to:
  /// **'链路自检全部通过'**
  String get selfCheckSummaryPassed;

  /// No description provided for @selfCheckDurationMs.
  ///
  /// In zh, this message translates to:
  /// **'{ms} ms'**
  String selfCheckDurationMs(int ms);

  /// No description provided for @selfCheckStepSandbox.
  ///
  /// In zh, this message translates to:
  /// **'1. 沙盒世界开局'**
  String get selfCheckStepSandbox;

  /// No description provided for @selfCheckStepContext.
  ///
  /// In zh, this message translates to:
  /// **'2. 上下文确定性构建'**
  String get selfCheckStepContext;

  /// No description provided for @selfCheckStepCheck.
  ///
  /// In zh, this message translates to:
  /// **'3. 世界书规范检查'**
  String get selfCheckStepCheck;

  /// No description provided for @selfCheckSandboxDetail.
  ///
  /// In zh, this message translates to:
  /// **'初始楼层 #{floor} · 文件 {fileCount} 份 · 当前时间 {currentTime}'**
  String selfCheckSandboxDetail(int floor, int fileCount, String currentTime);

  /// No description provided for @selfCheckContextDetail.
  ///
  /// In zh, this message translates to:
  /// **'渲染 {charCount} 字符 · 协议与世界状态标签齐备'**
  String selfCheckContextDetail(int charCount);

  /// No description provided for @selfCheckCheckDetail.
  ///
  /// In zh, this message translates to:
  /// **'{errorCount} 错误 · {hintCount} 提示 · 检查 {fileCount} 个文件'**
  String selfCheckCheckDetail(int errorCount, int hintCount, int fileCount);

  /// No description provided for @selfCheckPreviewTitle.
  ///
  /// In zh, this message translates to:
  /// **'上下文渲染节选'**
  String get selfCheckPreviewTitle;

  /// No description provided for @readingSampleTitle.
  ///
  /// In zh, this message translates to:
  /// **'编辑部排版基准'**
  String get readingSampleTitle;

  /// No description provided for @readingSampleBody.
  ///
  /// In zh, this message translates to:
  /// **'长篇交互叙事应当像翻阅一本装帧克制的精印小说：纸面柔和而不刺眼，行距舒展而有呼吸感，所有世界状态的推演与核对都在幕后静默完成。'**
  String get readingSampleBody;

  /// No description provided for @readingSampleMeta.
  ///
  /// In zh, this message translates to:
  /// **'行高 1.75 · 纸面暖底 · 1px 细线层级 · 零厚重阴影'**
  String get readingSampleMeta;

  /// No description provided for @bundleBytesFormat.
  ///
  /// In zh, this message translates to:
  /// **'{kb} KiB'**
  String bundleBytesFormat(String kb);

  /// No description provided for @commonCancel.
  ///
  /// In zh, this message translates to:
  /// **'取消'**
  String get commonCancel;

  /// No description provided for @commonConfirm.
  ///
  /// In zh, this message translates to:
  /// **'确认'**
  String get commonConfirm;

  /// No description provided for @commonSave.
  ///
  /// In zh, this message translates to:
  /// **'保存'**
  String get commonSave;

  /// No description provided for @commonClose.
  ///
  /// In zh, this message translates to:
  /// **'关闭'**
  String get commonClose;

  /// No description provided for @commonDelete.
  ///
  /// In zh, this message translates to:
  /// **'删除'**
  String get commonDelete;

  /// No description provided for @commonRetry.
  ///
  /// In zh, this message translates to:
  /// **'重试'**
  String get commonRetry;

  /// No description provided for @commonLoading.
  ///
  /// In zh, this message translates to:
  /// **'加载中…'**
  String get commonLoading;

  /// No description provided for @commonBack.
  ///
  /// In zh, this message translates to:
  /// **'返回'**
  String get commonBack;

  /// No description provided for @commonMore.
  ///
  /// In zh, this message translates to:
  /// **'更多'**
  String get commonMore;

  /// No description provided for @commonEmpty.
  ///
  /// In zh, this message translates to:
  /// **'暂无内容'**
  String get commonEmpty;

  /// No description provided for @libraryTitle.
  ///
  /// In zh, this message translates to:
  /// **'世界书架'**
  String get libraryTitle;

  /// No description provided for @librarySubtitle.
  ///
  /// In zh, this message translates to:
  /// **'翻开一部长篇互动世界，或从一句话开始生长'**
  String get librarySubtitle;

  /// No description provided for @libraryActionNewWorld.
  ///
  /// In zh, this message translates to:
  /// **'一句开世界'**
  String get libraryActionNewWorld;

  /// No description provided for @libraryActionImport.
  ///
  /// In zh, this message translates to:
  /// **'导入世界'**
  String get libraryActionImport;

  /// No description provided for @libraryActionSettings.
  ///
  /// In zh, this message translates to:
  /// **'设置'**
  String get libraryActionSettings;

  /// No description provided for @librarySourceBundled.
  ///
  /// In zh, this message translates to:
  /// **'体验世界'**
  String get librarySourceBundled;

  /// No description provided for @librarySourceSandbox.
  ///
  /// In zh, this message translates to:
  /// **'热生长'**
  String get librarySourceSandbox;

  /// No description provided for @librarySourceCard.
  ///
  /// In zh, this message translates to:
  /// **'导入卡'**
  String get librarySourceCard;

  /// No description provided for @librarySourceZip.
  ///
  /// In zh, this message translates to:
  /// **'世界包'**
  String get librarySourceZip;

  /// No description provided for @libraryFloorCount.
  ///
  /// In zh, this message translates to:
  /// **'第 {floor} 楼'**
  String libraryFloorCount(int floor);

  /// No description provided for @libraryPendingGrowthBadge.
  ///
  /// In zh, this message translates to:
  /// **'{count} 项待审'**
  String libraryPendingGrowthBadge(int count);

  /// No description provided for @libraryMenuExportPng.
  ///
  /// In zh, this message translates to:
  /// **'导出 .png 成品卡'**
  String get libraryMenuExportPng;

  /// No description provided for @libraryMenuExportZip.
  ///
  /// In zh, this message translates to:
  /// **'导出 .zip 世界包'**
  String get libraryMenuExportZip;

  /// No description provided for @libraryMenuDelete.
  ///
  /// In zh, this message translates to:
  /// **'删除世界'**
  String get libraryMenuDelete;

  /// No description provided for @libraryEmptyTitle.
  ///
  /// In zh, this message translates to:
  /// **'书架还是空的'**
  String get libraryEmptyTitle;

  /// No description provided for @libraryEmptyBody.
  ///
  /// In zh, this message translates to:
  /// **'你可以一句话开启零预设热生长世界、导入现有角色卡或世界包，也可以重新装入随包体验世界《三国演义》。'**
  String get libraryEmptyBody;

  /// No description provided for @libraryRestoreBundled.
  ///
  /// In zh, this message translates to:
  /// **'装入随包《三国演义》'**
  String get libraryRestoreBundled;

  /// No description provided for @libraryDeleteConfirmTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除这个世界？'**
  String get libraryDeleteConfirmTitle;

  /// No description provided for @libraryDeleteConfirmBody.
  ///
  /// In zh, this message translates to:
  /// **'将永久移除「{title}」的本地世界书文件与全部游玩存档，此操作不可撤销。'**
  String libraryDeleteConfirmBody(String title);

  /// No description provided for @libraryImportSuccess.
  ///
  /// In zh, this message translates to:
  /// **'已导入世界「{title}」'**
  String libraryImportSuccess(String title);

  /// No description provided for @libraryImportError.
  ///
  /// In zh, this message translates to:
  /// **'导入失败：{detail}'**
  String libraryImportError(String detail);

  /// No description provided for @libraryExportSuccess.
  ///
  /// In zh, this message translates to:
  /// **'已导出至 {path}（{kb} KiB）'**
  String libraryExportSuccess(String path, String kb);

  /// No description provided for @libraryExportError.
  ///
  /// In zh, this message translates to:
  /// **'导出失败：{detail}'**
  String libraryExportError(String detail);

  /// No description provided for @libraryNewDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'一句开世界（零预设热生长）'**
  String get libraryNewDialogTitle;

  /// No description provided for @libraryNewDialogSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'只需一句设定与主角称呼，后台记账将在游玩中自动为你生长角色、地点与事件。'**
  String get libraryNewDialogSubtitle;

  /// No description provided for @libraryNewFieldTitle.
  ///
  /// In zh, this message translates to:
  /// **'世界标题'**
  String get libraryNewFieldTitle;

  /// No description provided for @libraryNewFieldTitleHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：潮汐灯塔镇'**
  String get libraryNewFieldTitleHint;

  /// No description provided for @libraryNewFieldPremise.
  ///
  /// In zh, this message translates to:
  /// **'一句话开场设定'**
  String get libraryNewFieldPremise;

  /// No description provided for @libraryNewFieldPremiseHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：海雾常年不散的群岛港城，旧灯塔每逢满潮便会响起无人敲击的铜钟。'**
  String get libraryNewFieldPremiseHint;

  /// No description provided for @libraryNewFieldProtagonist.
  ///
  /// In zh, this message translates to:
  /// **'主角姓名（可选）'**
  String get libraryNewFieldProtagonist;

  /// No description provided for @libraryNewFieldProtagonistHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：林墨'**
  String get libraryNewFieldProtagonistHint;

  /// No description provided for @libraryNewFieldOpening.
  ///
  /// In zh, this message translates to:
  /// **'自定义开场白（可选，留空自动生成）'**
  String get libraryNewFieldOpening;

  /// No description provided for @libraryNewFieldOpeningHint.
  ///
  /// In zh, this message translates to:
  /// **'暮色降临，木栈道尽头的铜灯次第亮起……'**
  String get libraryNewFieldOpeningHint;

  /// No description provided for @libraryNewCreateAction.
  ///
  /// In zh, this message translates to:
  /// **'开启旅程'**
  String get libraryNewCreateAction;

  /// No description provided for @libraryNewTitleRequired.
  ///
  /// In zh, this message translates to:
  /// **'请填写世界标题或一句话设定'**
  String get libraryNewTitleRequired;

  /// No description provided for @libraryImportDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'选择要导入的文件'**
  String get libraryImportDialogTitle;

  /// No description provided for @libraryImportDialogHint.
  ///
  /// In zh, this message translates to:
  /// **'支持世界树 / SillyTavern 角色卡（.png / .json）与完整世界包（.zip）'**
  String get libraryImportDialogHint;

  /// No description provided for @settingsTitle.
  ///
  /// In zh, this message translates to:
  /// **'模型与阅读设置'**
  String get settingsTitle;

  /// No description provided for @settingsSavedToast.
  ///
  /// In zh, this message translates to:
  /// **'设置已保存'**
  String get settingsSavedToast;

  /// No description provided for @settingsSectionPrimary.
  ///
  /// In zh, this message translates to:
  /// **'主力模型配置'**
  String get settingsSectionPrimary;

  /// No description provided for @settingsSectionPrimaryLead.
  ///
  /// In zh, this message translates to:
  /// **'填写以下 3 项即可开箱游玩；未开启独立记账时自动复用主力模型。'**
  String get settingsSectionPrimaryLead;

  /// No description provided for @settingsFieldBaseUrl.
  ///
  /// In zh, this message translates to:
  /// **'API Base URL'**
  String get settingsFieldBaseUrl;

  /// No description provided for @settingsFieldBaseUrlHint.
  ///
  /// In zh, this message translates to:
  /// **'https://api.openai.com/v1'**
  String get settingsFieldBaseUrlHint;

  /// No description provided for @settingsFieldApiKey.
  ///
  /// In zh, this message translates to:
  /// **'API Key'**
  String get settingsFieldApiKey;

  /// No description provided for @settingsFieldApiKeyHint.
  ///
  /// In zh, this message translates to:
  /// **'仅存于本机设置文件，绝不写入日志'**
  String get settingsFieldApiKeyHint;

  /// No description provided for @settingsFieldModel.
  ///
  /// In zh, this message translates to:
  /// **'模型名称'**
  String get settingsFieldModel;

  /// No description provided for @settingsFieldModelHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：gpt-4o / deepseek-chat / gemini-2.5-pro'**
  String get settingsFieldModelHint;

  /// No description provided for @settingsTestConnection.
  ///
  /// In zh, this message translates to:
  /// **'测试连接'**
  String get settingsTestConnection;

  /// No description provided for @settingsTestingConnection.
  ///
  /// In zh, this message translates to:
  /// **'正在测试…'**
  String get settingsTestingConnection;

  /// No description provided for @settingsTestPassed.
  ///
  /// In zh, this message translates to:
  /// **'连接成功（{ms} ms）：{preview}'**
  String settingsTestPassed(int ms, String preview);

  /// No description provided for @settingsTestFailed.
  ///
  /// In zh, this message translates to:
  /// **'连接未通过：{detail}'**
  String settingsTestFailed(String detail);

  /// No description provided for @settingsSectionAdvanced.
  ///
  /// In zh, this message translates to:
  /// **'进阶设置（双模型分离与记账格式）'**
  String get settingsSectionAdvanced;

  /// No description provided for @settingsSectionAdvancedLead.
  ///
  /// In zh, this message translates to:
  /// **'可选独立轻量记账模型、应答格式与采样参数'**
  String get settingsSectionAdvancedLead;

  /// No description provided for @settingsSeparateBookkeeper.
  ///
  /// In zh, this message translates to:
  /// **'开启独立记账模型分离'**
  String get settingsSeparateBookkeeper;

  /// No description provided for @settingsSeparateBookkeeperDesc.
  ///
  /// In zh, this message translates to:
  /// **'后台记账不带聊天历史，可指定更快的轻量模型降低延迟与费用'**
  String get settingsSeparateBookkeeperDesc;

  /// No description provided for @settingsBookkeeperBaseUrl.
  ///
  /// In zh, this message translates to:
  /// **'记账模型 API Base URL'**
  String get settingsBookkeeperBaseUrl;

  /// No description provided for @settingsBookkeeperApiKey.
  ///
  /// In zh, this message translates to:
  /// **'记账模型 API Key'**
  String get settingsBookkeeperApiKey;

  /// No description provided for @settingsBookkeeperModel.
  ///
  /// In zh, this message translates to:
  /// **'记账模型名称'**
  String get settingsBookkeeperModel;

  /// No description provided for @settingsResponseModeLabel.
  ///
  /// In zh, this message translates to:
  /// **'记账应答格式'**
  String get settingsResponseModeLabel;

  /// No description provided for @settingsResponseModePromptJson.
  ///
  /// In zh, this message translates to:
  /// **'提示词要求 JSON（推荐，兼容性最佳）'**
  String get settingsResponseModePromptJson;

  /// No description provided for @settingsResponseModeJsonSchema.
  ///
  /// In zh, this message translates to:
  /// **'结构化输出 json_schema'**
  String get settingsResponseModeJsonSchema;

  /// No description provided for @settingsTemperatureLabel.
  ///
  /// In zh, this message translates to:
  /// **'叙事温度（Temperature）'**
  String get settingsTemperatureLabel;

  /// No description provided for @settingsMaxTokensLabel.
  ///
  /// In zh, this message translates to:
  /// **'最大输出长度（Max Tokens）'**
  String get settingsMaxTokensLabel;

  /// No description provided for @settingsSectionReading.
  ///
  /// In zh, this message translates to:
  /// **'阅读外观与排版'**
  String get settingsSectionReading;

  /// No description provided for @settingsThemeModeLabel.
  ///
  /// In zh, this message translates to:
  /// **'色彩主题'**
  String get settingsThemeModeLabel;

  /// No description provided for @settingsFontSizeLabel.
  ///
  /// In zh, this message translates to:
  /// **'正文字号：{size} pt'**
  String settingsFontSizeLabel(String size);

  /// No description provided for @settingsLineHeightLabel.
  ///
  /// In zh, this message translates to:
  /// **'行距倍数：{height}'**
  String settingsLineHeightLabel(String height);

  /// No description provided for @settingsReadingPreviewText.
  ///
  /// In zh, this message translates to:
  /// **'秋雨落在青石巷口，灯笼的光在湿漉漉的瓦檐下微微摇晃。远处传来更鼓声，世界在无声处记下了这一刻的脚步。'**
  String get settingsReadingPreviewText;

  /// No description provided for @settingsSectionDiagnostics.
  ///
  /// In zh, this message translates to:
  /// **'关于与引擎诊断'**
  String get settingsSectionDiagnostics;

  /// No description provided for @settingsDiagnosticsSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'查看 QuickJS 单源内核指纹并运行端到端链路自检'**
  String get settingsDiagnosticsSubtitle;

  /// No description provided for @settingsOpenDiagnostics.
  ///
  /// In zh, this message translates to:
  /// **'打开诊断台'**
  String get settingsOpenDiagnostics;

  /// No description provided for @playMenuCanonize.
  ///
  /// In zh, this message translates to:
  /// **'外部 .jsonl 对话合流'**
  String get playMenuCanonize;

  /// No description provided for @playMenuExportPng.
  ///
  /// In zh, this message translates to:
  /// **'导出 .png 成品卡'**
  String get playMenuExportPng;

  /// No description provided for @playMenuExportZip.
  ///
  /// In zh, this message translates to:
  /// **'导出 .zip 世界包'**
  String get playMenuExportZip;

  /// No description provided for @playMenuSaves.
  ///
  /// In zh, this message translates to:
  /// **'存档管理'**
  String get playMenuSaves;

  /// No description provided for @playTooltipGrowthInbox.
  ///
  /// In zh, this message translates to:
  /// **'热生长审阅收件箱'**
  String get playTooltipGrowthInbox;

  /// No description provided for @playTooltipStateDrawer.
  ///
  /// In zh, this message translates to:
  /// **'只读状态抽屉'**
  String get playTooltipStateDrawer;

  /// No description provided for @playTooltipWorldViewer.
  ///
  /// In zh, this message translates to:
  /// **'只读世界树与档案'**
  String get playTooltipWorldViewer;

  /// No description provided for @playPlayerLabel.
  ///
  /// In zh, this message translates to:
  /// **'你的行动'**
  String get playPlayerLabel;

  /// No description provided for @playOpeningTag.
  ///
  /// In zh, this message translates to:
  /// **'序幕 · 开场白'**
  String get playOpeningTag;

  /// No description provided for @playFloorTag.
  ///
  /// In zh, this message translates to:
  /// **'第 {floor} 楼'**
  String playFloorTag(int floor);

  /// No description provided for @playStreamingStatus.
  ///
  /// In zh, this message translates to:
  /// **'正在续写叙事…'**
  String get playStreamingStatus;

  /// No description provided for @playBookkeepingStatus.
  ///
  /// In zh, this message translates to:
  /// **'后台记账与热生长推演中…'**
  String get playBookkeepingStatus;

  /// No description provided for @playStopGeneration.
  ///
  /// In zh, this message translates to:
  /// **'停止生成'**
  String get playStopGeneration;

  /// No description provided for @playInputHint.
  ///
  /// In zh, this message translates to:
  /// **'写下你的言行与抉择…'**
  String get playInputHint;

  /// No description provided for @playSendTooltip.
  ///
  /// In zh, this message translates to:
  /// **'发送行动'**
  String get playSendTooltip;

  /// No description provided for @playActionRegenerate.
  ///
  /// In zh, this message translates to:
  /// **'重生成'**
  String get playActionRegenerate;

  /// No description provided for @playActionRollback.
  ///
  /// In zh, this message translates to:
  /// **'回退一楼'**
  String get playActionRollback;

  /// No description provided for @playRollbackConfirmTitle.
  ///
  /// In zh, this message translates to:
  /// **'回退至上一楼？'**
  String get playRollbackConfirmTitle;

  /// No description provided for @playRollbackConfirmBody.
  ///
  /// In zh, this message translates to:
  /// **'将撤回第 {floor} 楼的叙事正文、世界状态变更与该楼层产生的热生长条目。'**
  String playRollbackConfirmBody(int floor);

  /// No description provided for @playModelNotConfiguredTitle.
  ///
  /// In zh, this message translates to:
  /// **'尚未配置模型连接'**
  String get playModelNotConfiguredTitle;

  /// No description provided for @playModelNotConfiguredBody.
  ///
  /// In zh, this message translates to:
  /// **'你可以自由浏览开场白、状态抽屉与世界树；如需开始互动叙事，请先填写 API 地址、密钥与模型名称。'**
  String get playModelNotConfiguredBody;

  /// No description provided for @playGoConfigureModel.
  ///
  /// In zh, this message translates to:
  /// **'去配置模型'**
  String get playGoConfigureModel;

  /// No description provided for @playBookkeeperWarningPrefix.
  ///
  /// In zh, this message translates to:
  /// **'叙事已保留，后台记账提示：'**
  String get playBookkeeperWarningPrefix;

  /// No description provided for @playSavesSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'存档管理'**
  String get playSavesSheetTitle;

  /// No description provided for @playSavesCreateAction.
  ///
  /// In zh, this message translates to:
  /// **'新建存档'**
  String get playSavesCreateAction;

  /// No description provided for @playSavesCreateHint.
  ///
  /// In zh, this message translates to:
  /// **'存档名称（例如：分支二）'**
  String get playSavesCreateHint;

  /// No description provided for @playSavesActiveTag.
  ///
  /// In zh, this message translates to:
  /// **'当前'**
  String get playSavesActiveTag;

  /// No description provided for @growthSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'热生长收件箱'**
  String get growthSheetTitle;

  /// No description provided for @growthSheetSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'审阅后台记账自动生长的新人物、地点、事件与状态变更，不打断阅读流。'**
  String get growthSheetSubtitle;

  /// No description provided for @growthSheetEmpty.
  ///
  /// In zh, this message translates to:
  /// **'当前没有热生长记录。开启互动后，新出场人物与地点会自动汇总于此。'**
  String get growthSheetEmpty;

  /// No description provided for @growthPendingCountLabel.
  ///
  /// In zh, this message translates to:
  /// **'待审阅 {count} 项'**
  String growthPendingCountLabel(int count);

  /// No description provided for @growthKindRole.
  ///
  /// In zh, this message translates to:
  /// **'新人物'**
  String get growthKindRole;

  /// No description provided for @growthKindLocation.
  ///
  /// In zh, this message translates to:
  /// **'新地点'**
  String get growthKindLocation;

  /// No description provided for @growthKindFaction.
  ///
  /// In zh, this message translates to:
  /// **'新势力'**
  String get growthKindFaction;

  /// No description provided for @growthKindEquipment.
  ///
  /// In zh, this message translates to:
  /// **'新装备'**
  String get growthKindEquipment;

  /// No description provided for @growthKindEvent.
  ///
  /// In zh, this message translates to:
  /// **'新事件'**
  String get growthKindEvent;

  /// No description provided for @growthKindStateChange.
  ///
  /// In zh, this message translates to:
  /// **'状态变更'**
  String get growthKindStateChange;

  /// No description provided for @growthStatusPending.
  ///
  /// In zh, this message translates to:
  /// **'待审阅'**
  String get growthStatusPending;

  /// No description provided for @growthStatusAccepted.
  ///
  /// In zh, this message translates to:
  /// **'已接受'**
  String get growthStatusAccepted;

  /// No description provided for @growthStatusEdited.
  ///
  /// In zh, this message translates to:
  /// **'已轻改'**
  String get growthStatusEdited;

  /// No description provided for @growthStatusDiscarded.
  ///
  /// In zh, this message translates to:
  /// **'已丢弃'**
  String get growthStatusDiscarded;

  /// No description provided for @growthActionAccept.
  ///
  /// In zh, this message translates to:
  /// **'接受'**
  String get growthActionAccept;

  /// No description provided for @growthActionEdit.
  ///
  /// In zh, this message translates to:
  /// **'轻改'**
  String get growthActionEdit;

  /// No description provided for @growthActionDiscard.
  ///
  /// In zh, this message translates to:
  /// **'丢弃'**
  String get growthActionDiscard;

  /// No description provided for @growthEditDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'轻改条目'**
  String get growthEditDialogTitle;

  /// No description provided for @growthEditFieldTitle.
  ///
  /// In zh, this message translates to:
  /// **'名称 / 标题'**
  String get growthEditFieldTitle;

  /// No description provided for @growthEditFieldSummary.
  ///
  /// In zh, this message translates to:
  /// **'简述 / 数值内容'**
  String get growthEditFieldSummary;

  /// No description provided for @growthActionAppliedToast.
  ///
  /// In zh, this message translates to:
  /// **'已更新世界书与状态'**
  String get growthActionAppliedToast;

  /// No description provided for @stateDrawerTitle.
  ///
  /// In zh, this message translates to:
  /// **'当前世界状态'**
  String get stateDrawerTitle;

  /// No description provided for @stateDrawerReadonlyBadge.
  ///
  /// In zh, this message translates to:
  /// **'只读'**
  String get stateDrawerReadonlyBadge;

  /// No description provided for @stateSectionAnchor.
  ///
  /// In zh, this message translates to:
  /// **'时空锚点'**
  String get stateSectionAnchor;

  /// No description provided for @stateLabelWorldline.
  ///
  /// In zh, this message translates to:
  /// **'世界线'**
  String get stateLabelWorldline;

  /// No description provided for @stateLabelWorldlineDefault.
  ///
  /// In zh, this message translates to:
  /// **'主世界线'**
  String get stateLabelWorldlineDefault;

  /// No description provided for @stateLabelTime.
  ///
  /// In zh, this message translates to:
  /// **'当前时间'**
  String get stateLabelTime;

  /// No description provided for @stateLabelLocation.
  ///
  /// In zh, this message translates to:
  /// **'当前位置'**
  String get stateLabelLocation;

  /// No description provided for @stateSectionPresent.
  ///
  /// In zh, this message translates to:
  /// **'在场与已出场人物'**
  String get stateSectionPresent;

  /// No description provided for @statePresentTag.
  ///
  /// In zh, this message translates to:
  /// **'在场'**
  String get statePresentTag;

  /// No description provided for @stateAppearedTag.
  ///
  /// In zh, this message translates to:
  /// **'已出场'**
  String get stateAppearedTag;

  /// No description provided for @statePlayerTag.
  ///
  /// In zh, this message translates to:
  /// **'玩家'**
  String get statePlayerTag;

  /// No description provided for @stateSectionVariables.
  ///
  /// In zh, this message translates to:
  /// **'本局变量与剧情标记'**
  String get stateSectionVariables;

  /// No description provided for @stateSectionHooks.
  ///
  /// In zh, this message translates to:
  /// **'活跃动态伏笔'**
  String get stateSectionHooks;

  /// No description provided for @stateSectionReceipts.
  ///
  /// In zh, this message translates to:
  /// **'近期事件回执'**
  String get stateSectionReceipts;

  /// No description provided for @viewerTitle.
  ///
  /// In zh, this message translates to:
  /// **'世界树与档案'**
  String get viewerTitle;

  /// No description provided for @viewerReadonlyBadge.
  ///
  /// In zh, this message translates to:
  /// **'只读'**
  String get viewerReadonlyBadge;

  /// No description provided for @viewerTabTree.
  ///
  /// In zh, this message translates to:
  /// **'事件树'**
  String get viewerTabTree;

  /// No description provided for @viewerTabCharacters.
  ///
  /// In zh, this message translates to:
  /// **'角色档案'**
  String get viewerTabCharacters;

  /// No description provided for @viewerTabWorld.
  ///
  /// In zh, this message translates to:
  /// **'世界设定'**
  String get viewerTabWorld;

  /// No description provided for @viewerAllWorldlines.
  ///
  /// In zh, this message translates to:
  /// **'全部世界线'**
  String get viewerAllWorldlines;

  /// No description provided for @viewerResetZoom.
  ///
  /// In zh, this message translates to:
  /// **'重置缩放'**
  String get viewerResetZoom;

  /// No description provided for @viewerLegendCurrent.
  ///
  /// In zh, this message translates to:
  /// **'当前锚点'**
  String get viewerLegendCurrent;

  /// No description provided for @viewerLegendOccurred.
  ///
  /// In zh, this message translates to:
  /// **'已发生'**
  String get viewerLegendOccurred;

  /// No description provided for @viewerLegendUpcoming.
  ///
  /// In zh, this message translates to:
  /// **'未发生'**
  String get viewerLegendUpcoming;

  /// No description provided for @viewerLegendDynamic.
  ///
  /// In zh, this message translates to:
  /// **'动态事件'**
  String get viewerLegendDynamic;

  /// No description provided for @viewerEventTime.
  ///
  /// In zh, this message translates to:
  /// **'时间'**
  String get viewerEventTime;

  /// No description provided for @viewerEventBranch.
  ///
  /// In zh, this message translates to:
  /// **'分支'**
  String get viewerEventBranch;

  /// No description provided for @viewerEventParticipants.
  ///
  /// In zh, this message translates to:
  /// **'参与角色'**
  String get viewerEventParticipants;

  /// No description provided for @viewerEventLocations.
  ///
  /// In zh, this message translates to:
  /// **'关联地点'**
  String get viewerEventLocations;

  /// No description provided for @viewerEventPreconditions.
  ///
  /// In zh, this message translates to:
  /// **'前置事件'**
  String get viewerEventPreconditions;

  /// No description provided for @viewerEventSummary.
  ///
  /// In zh, this message translates to:
  /// **'事件概要'**
  String get viewerEventSummary;

  /// No description provided for @viewerSearchHint.
  ///
  /// In zh, this message translates to:
  /// **'按名称、别名或关键词筛选…'**
  String get viewerSearchHint;

  /// No description provided for @viewerEmptyTree.
  ///
  /// In zh, this message translates to:
  /// **'当前世界尚无事件节点，随着游玩推进将自动生长。'**
  String get viewerEmptyTree;

  /// No description provided for @viewerEmptyCharacters.
  ///
  /// In zh, this message translates to:
  /// **'未找到匹配的角色档案。'**
  String get viewerEmptyCharacters;

  /// No description provided for @viewerEmptySettings.
  ///
  /// In zh, this message translates to:
  /// **'未找到匹配的世界设定条目。'**
  String get viewerEmptySettings;

  /// No description provided for @viewerSectionLocations.
  ///
  /// In zh, this message translates to:
  /// **'地点库'**
  String get viewerSectionLocations;

  /// No description provided for @viewerSectionFactions.
  ///
  /// In zh, this message translates to:
  /// **'势力库'**
  String get viewerSectionFactions;

  /// No description provided for @viewerSectionEquipments.
  ///
  /// In zh, this message translates to:
  /// **'装备库'**
  String get viewerSectionEquipments;

  /// No description provided for @viewerSectionOverview.
  ///
  /// In zh, this message translates to:
  /// **'世界概况与准则'**
  String get viewerSectionOverview;

  /// No description provided for @viewerProfileBasicInfo.
  ///
  /// In zh, this message translates to:
  /// **'基本信息'**
  String get viewerProfileBasicInfo;

  /// No description provided for @viewerProfileImpression.
  ///
  /// In zh, this message translates to:
  /// **'角色印象'**
  String get viewerProfileImpression;

  /// No description provided for @viewerProfileActiveTag.
  ///
  /// In zh, this message translates to:
  /// **'当前分期'**
  String get viewerProfileActiveTag;

  /// No description provided for @viewerParentLocation.
  ///
  /// In zh, this message translates to:
  /// **'上级：{parent}'**
  String viewerParentLocation(String parent);

  /// No description provided for @canonizeDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'外部 .jsonl 对话合流'**
  String get canonizeDialogTitle;

  /// No description provided for @canonizeDialogSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'提取外部聊天记录中的剧情进展，以续章开局方案无损合流至当前世界书。'**
  String get canonizeDialogSubtitle;

  /// No description provided for @canonizePickFileAction.
  ///
  /// In zh, this message translates to:
  /// **'选择 .jsonl 文件'**
  String get canonizePickFileAction;

  /// No description provided for @canonizePlanIdLabel.
  ///
  /// In zh, this message translates to:
  /// **'续章方案名称（可选）'**
  String get canonizePlanIdLabel;

  /// No description provided for @canonizePlanIdHint.
  ///
  /// In zh, this message translates to:
  /// **'留空自动按时间命名'**
  String get canonizePlanIdHint;

  /// No description provided for @canonizePreviewSummary.
  ///
  /// In zh, this message translates to:
  /// **'共提取 {floors} 楼（含世界树快照 {yggFloors} 楼）· 有效对话 {turns} 条'**
  String canonizePreviewSummary(int floors, int yggFloors, int turns);

  /// No description provided for @canonizePatchedFilesTitle.
  ///
  /// In zh, this message translates to:
  /// **'待写入的世界书补丁（{count} 份）'**
  String canonizePatchedFilesTitle(int count);

  /// No description provided for @canonizeApplyAction.
  ///
  /// In zh, this message translates to:
  /// **'确认合流写入'**
  String get canonizeApplyAction;

  /// No description provided for @canonizeAppliedSuccess.
  ///
  /// In zh, this message translates to:
  /// **'对话合流已完成，新开局方案：{planId}'**
  String canonizeAppliedSuccess(String planId);
}

class _AppLocalizationsDelegate
    extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  Future<AppLocalizations> load(Locale locale) {
    return SynchronousFuture<AppLocalizations>(lookupAppLocalizations(locale));
  }

  @override
  bool isSupported(Locale locale) =>
      <String>['zh'].contains(locale.languageCode);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}

AppLocalizations lookupAppLocalizations(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'zh':
      return AppLocalizationsZh();
  }

  throw FlutterError(
    'AppLocalizations.delegate failed to load unsupported locale "$locale". This is likely '
    'an issue with the localizations generation tool. Please file an issue '
    'on GitHub with a reproducible sample app and the gen-l10n configuration '
    'that was used.',
  );
}
