import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/intl.dart' as intl;

import 'app_localizations_en.dart';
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
  static const List<Locale> supportedLocales = <Locale>[
    Locale('en'),
    Locale('zh'),
  ];

  /// No description provided for @appTitle.
  ///
  /// In zh, this message translates to:
  /// **'Yggdrasill'**
  String get appTitle;

  /// No description provided for @bootstrapSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'v1.4.0 引擎诊断'**
  String get bootstrapSubtitle;

  /// No description provided for @bootstrapEditionBadge.
  ///
  /// In zh, this message translates to:
  /// **'本地引擎'**
  String get bootstrapEditionBadge;

  /// No description provided for @themeSwitchToDark.
  ///
  /// In zh, this message translates to:
  /// **'切换暗色'**
  String get themeSwitchToDark;

  /// No description provided for @themeSwitchToLight.
  ///
  /// In zh, this message translates to:
  /// **'切换亮色'**
  String get themeSwitchToLight;

  /// No description provided for @themeLabelLight.
  ///
  /// In zh, this message translates to:
  /// **'亮色'**
  String get themeLabelLight;

  /// No description provided for @themeLabelDark.
  ///
  /// In zh, this message translates to:
  /// **'暗色'**
  String get themeLabelDark;

  /// No description provided for @themeLabelSystem.
  ///
  /// In zh, this message translates to:
  /// **'跟随系统'**
  String get themeLabelSystem;

  /// No description provided for @themePresetGallery.
  ///
  /// In zh, this message translates to:
  /// **'素白'**
  String get themePresetGallery;

  /// No description provided for @themePresetPaper.
  ///
  /// In zh, this message translates to:
  /// **'暖纸'**
  String get themePresetPaper;

  /// No description provided for @engineCardTitle.
  ///
  /// In zh, this message translates to:
  /// **'引擎状态'**
  String get engineCardTitle;

  /// No description provided for @engineCardSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'由 Rust QuickJS 加载核心引擎'**
  String get engineCardSubtitle;

  /// No description provided for @engineStatusReady.
  ///
  /// In zh, this message translates to:
  /// **'QuickJS 已就绪'**
  String get engineStatusReady;

  /// No description provided for @engineStatusLoading.
  ///
  /// In zh, this message translates to:
  /// **'正在加载 Rust 内核…'**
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
  /// **'Rust, rquickjs, rustls'**
  String get engineMetricRuntimeValue;

  /// No description provided for @engineMetricBundleSize.
  ///
  /// In zh, this message translates to:
  /// **'引擎体积'**
  String get engineMetricBundleSize;

  /// No description provided for @engineMetricFingerprint.
  ///
  /// In zh, this message translates to:
  /// **'SHA-256 校验值'**
  String get engineMetricFingerprint;

  /// No description provided for @engineRetryAction.
  ///
  /// In zh, this message translates to:
  /// **'重新读取状态'**
  String get engineRetryAction;

  /// No description provided for @selfCheckSectionTitle.
  ///
  /// In zh, this message translates to:
  /// **'引擎自检'**
  String get selfCheckSectionTitle;

  /// No description provided for @selfCheckSectionLead.
  ///
  /// In zh, this message translates to:
  /// **'经由 Rust 与 QuickJS 依次执行世界开局、上下文构建与规则检查。'**
  String get selfCheckSectionLead;

  /// No description provided for @selfCheckRunAction.
  ///
  /// In zh, this message translates to:
  /// **'运行自检'**
  String get selfCheckRunAction;

  /// No description provided for @selfCheckRunningAction.
  ///
  /// In zh, this message translates to:
  /// **'自检执行中…'**
  String get selfCheckRunningAction;

  /// No description provided for @selfCheckEmptyTitle.
  ///
  /// In zh, this message translates to:
  /// **'尚未运行自检'**
  String get selfCheckEmptyTitle;

  /// No description provided for @selfCheckEmptyBody.
  ///
  /// In zh, this message translates to:
  /// **'运行后将展示各阶段耗时、校验计数与上下文预览。'**
  String get selfCheckEmptyBody;

  /// No description provided for @selfCheckErrorTitle.
  ///
  /// In zh, this message translates to:
  /// **'自检执行未通过'**
  String get selfCheckErrorTitle;

  /// No description provided for @selfCheckSummaryPassed.
  ///
  /// In zh, this message translates to:
  /// **'引擎自检全部通过'**
  String get selfCheckSummaryPassed;

  /// No description provided for @selfCheckDurationMs.
  ///
  /// In zh, this message translates to:
  /// **'{ms} ms'**
  String selfCheckDurationMs(int ms);

  /// No description provided for @selfCheckStepSandbox.
  ///
  /// In zh, this message translates to:
  /// **'1. 世界开局初始化'**
  String get selfCheckStepSandbox;

  /// No description provided for @selfCheckStepContext.
  ///
  /// In zh, this message translates to:
  /// **'2. 上下文构建'**
  String get selfCheckStepContext;

  /// No description provided for @selfCheckStepCheck.
  ///
  /// In zh, this message translates to:
  /// **'3. 世界书规则检查'**
  String get selfCheckStepCheck;

  /// No description provided for @selfCheckSandboxDetail.
  ///
  /// In zh, this message translates to:
  /// **'初始第 {floor} 轮 · 文件 {fileCount} 份 · 当前时间 {currentTime}'**
  String selfCheckSandboxDetail(int floor, int fileCount, String currentTime);

  /// No description provided for @selfCheckContextDetail.
  ///
  /// In zh, this message translates to:
  /// **'共 {charCount} 字符 · 协议与世界状态标签齐全'**
  String selfCheckContextDetail(int charCount);

  /// No description provided for @selfCheckCheckDetail.
  ///
  /// In zh, this message translates to:
  /// **'{errorCount} 错误 · {hintCount} 提示 · 检查 {fileCount} 个文件'**
  String selfCheckCheckDetail(int errorCount, int hintCount, int fileCount);

  /// No description provided for @selfCheckPreviewTitle.
  ///
  /// In zh, this message translates to:
  /// **'上下文节选'**
  String get selfCheckPreviewTitle;

  /// No description provided for @readingSampleTitle.
  ///
  /// In zh, this message translates to:
  /// **'排版预览'**
  String get readingSampleTitle;

  /// No description provided for @readingSampleBody.
  ///
  /// In zh, this message translates to:
  /// **'秋雨落在青石巷口，灯笼的光在湿漉漉的瓦檐下微微摇晃。远处传来更鼓声，夜色渐深。'**
  String get readingSampleBody;

  /// No description provided for @readingSampleMeta.
  ///
  /// In zh, this message translates to:
  /// **'行高 1.75，字号 16 pt'**
  String get readingSampleMeta;

  /// No description provided for @bundleBytesFormat.
  ///
  /// In zh, this message translates to:
  /// **'{kb} KB'**
  String bundleBytesFormat(String kb);

  /// No description provided for @commonBack.
  ///
  /// In zh, this message translates to:
  /// **'返回'**
  String get commonBack;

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
  /// **'我的作品'**
  String get libraryTitle;

  /// No description provided for @libraryActionNewWorld.
  ///
  /// In zh, this message translates to:
  /// **'新建作品'**
  String get libraryActionNewWorld;

  /// No description provided for @libraryActionImport.
  ///
  /// In zh, this message translates to:
  /// **'导入'**
  String get libraryActionImport;

  /// No description provided for @libraryActionSettings.
  ///
  /// In zh, this message translates to:
  /// **'设置'**
  String get libraryActionSettings;

  /// No description provided for @libraryFloorCount.
  ///
  /// In zh, this message translates to:
  /// **'第 {floor} 轮'**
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
  /// **'删除作品'**
  String get libraryMenuDelete;

  /// No description provided for @libraryEmptyTitle.
  ///
  /// In zh, this message translates to:
  /// **'暂无作品'**
  String get libraryEmptyTitle;

  /// No description provided for @libraryEmptyBody.
  ///
  /// In zh, this message translates to:
  /// **'可新建作品，或从角色卡、世界包导入。'**
  String get libraryEmptyBody;

  /// No description provided for @libraryActionSamples.
  ///
  /// In zh, this message translates to:
  /// **'示例'**
  String get libraryActionSamples;

  /// No description provided for @librarySampleSanguoTitle.
  ///
  /// In zh, this message translates to:
  /// **'《三国演义》'**
  String get librarySampleSanguoTitle;

  /// No description provided for @librarySampleCamelotTitle.
  ///
  /// In zh, this message translates to:
  /// **'《卡美洛的崛起》'**
  String get librarySampleCamelotTitle;

  /// No description provided for @librarySampleInstallAction.
  ///
  /// In zh, this message translates to:
  /// **'装入{title}'**
  String librarySampleInstallAction(String title);

  /// No description provided for @librarySampleRestoreAction.
  ///
  /// In zh, this message translates to:
  /// **'重置{title}'**
  String librarySampleRestoreAction(String title);

  /// No description provided for @libraryMenuResetBundled.
  ///
  /// In zh, this message translates to:
  /// **'重置示例作品'**
  String get libraryMenuResetBundled;

  /// No description provided for @libraryResetBundledTitle.
  ///
  /// In zh, this message translates to:
  /// **'重置示例作品'**
  String get libraryResetBundledTitle;

  /// No description provided for @libraryResetBundledBody.
  ///
  /// In zh, this message translates to:
  /// **'将{title}恢复为当前内置最新版本。你在该示例中的改动会被清除，其他作品不受影响。'**
  String libraryResetBundledBody(String title);

  /// No description provided for @libraryResetBundledConfirm.
  ///
  /// In zh, this message translates to:
  /// **'重置'**
  String get libraryResetBundledConfirm;

  /// No description provided for @libraryDeleteConfirmTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除这部作品？'**
  String get libraryDeleteConfirmTitle;

  /// No description provided for @libraryDeleteConfirmBody.
  ///
  /// In zh, this message translates to:
  /// **'将永久移除「{title}」的本地世界书文件与全部扮演存档，此操作不可撤销。'**
  String libraryDeleteConfirmBody(String title);

  /// No description provided for @libraryImportSuccess.
  ///
  /// In zh, this message translates to:
  /// **'已导入「{title}」'**
  String libraryImportSuccess(String title);

  /// No description provided for @libraryImportError.
  ///
  /// In zh, this message translates to:
  /// **'导入失败：{detail}'**
  String libraryImportError(String detail);

  /// No description provided for @libraryExportSuccess.
  ///
  /// In zh, this message translates to:
  /// **'已导出至 {path}（{kb} KB）'**
  String libraryExportSuccess(String path, String kb);

  /// No description provided for @libraryExportError.
  ///
  /// In zh, this message translates to:
  /// **'导出失败：{detail}'**
  String libraryExportError(String detail);

  /// No description provided for @libraryNewDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'新建作品'**
  String get libraryNewDialogTitle;

  /// No description provided for @libraryNewFieldTitle.
  ///
  /// In zh, this message translates to:
  /// **'作品名称'**
  String get libraryNewFieldTitle;

  /// No description provided for @libraryNewFieldTitleHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：潮汐灯塔镇'**
  String get libraryNewFieldTitleHint;

  /// No description provided for @libraryNewFieldPremise.
  ///
  /// In zh, this message translates to:
  /// **'世界背景（可选）'**
  String get libraryNewFieldPremise;

  /// No description provided for @libraryNewFieldPremiseHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：海雾常年不散的群岛港城，旧灯塔每逢满潮便会响起无人敲击的铜钟。'**
  String get libraryNewFieldPremiseHint;

  /// No description provided for @libraryNewFieldProtagonist.
  ///
  /// In zh, this message translates to:
  /// **'主角（可选）'**
  String get libraryNewFieldProtagonist;

  /// No description provided for @libraryNewFieldProtagonistHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：林墨'**
  String get libraryNewFieldProtagonistHint;

  /// No description provided for @libraryNewFieldOpening.
  ///
  /// In zh, this message translates to:
  /// **'开场白（可选）'**
  String get libraryNewFieldOpening;

  /// No description provided for @libraryNewFieldOpeningHint.
  ///
  /// In zh, this message translates to:
  /// **'暮色降临，木栈道尽头的铜灯次第亮起…'**
  String get libraryNewFieldOpeningHint;

  /// No description provided for @libraryNewCreateAction.
  ///
  /// In zh, this message translates to:
  /// **'创建作品'**
  String get libraryNewCreateAction;

  /// No description provided for @libraryNewTitleRequired.
  ///
  /// In zh, this message translates to:
  /// **'请填写作品名称或世界背景'**
  String get libraryNewTitleRequired;

  /// No description provided for @libraryNewAdvancedToggle.
  ///
  /// In zh, this message translates to:
  /// **'高级'**
  String get libraryNewAdvancedToggle;

  /// No description provided for @libraryImportDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'选择要导入的文件'**
  String get libraryImportDialogTitle;

  /// No description provided for @settingsTitle.
  ///
  /// In zh, this message translates to:
  /// **'设置'**
  String get settingsTitle;

  /// No description provided for @settingsAutoSavingStatus.
  ///
  /// In zh, this message translates to:
  /// **'保存中…'**
  String get settingsAutoSavingStatus;

  /// No description provided for @settingsAutoSavedStatus.
  ///
  /// In zh, this message translates to:
  /// **'已自动保存'**
  String get settingsAutoSavedStatus;

  /// No description provided for @settingsAutoSaveFailedStatus.
  ///
  /// In zh, this message translates to:
  /// **'自动保存失败'**
  String get settingsAutoSaveFailedStatus;

  /// No description provided for @settingsSectionPrimary.
  ///
  /// In zh, this message translates to:
  /// **'主力模型'**
  String get settingsSectionPrimary;

  /// No description provided for @settingsSectionPrimaryLead.
  ///
  /// In zh, this message translates to:
  /// **'填写以下 3 项即可使用；未开启独立后台模型时默认复用主力模型。'**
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
  /// **'启用云端同步后，密钥会随设置加密同步。'**
  String get settingsFieldApiKeyHint;

  /// No description provided for @settingsFieldModel.
  ///
  /// In zh, this message translates to:
  /// **'模型名称'**
  String get settingsFieldModel;

  /// No description provided for @settingsFieldModelHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：gpt-4o, deepseek-chat, gemini-2.5-pro'**
  String get settingsFieldModelHint;

  /// No description provided for @settingsModelsRefreshTooltip.
  ///
  /// In zh, this message translates to:
  /// **'刷新可用模型列表'**
  String get settingsModelsRefreshTooltip;

  /// No description provided for @settingsModelsSelectTooltip.
  ///
  /// In zh, this message translates to:
  /// **'选择可用模型'**
  String get settingsModelsSelectTooltip;

  /// No description provided for @settingsModelsFetchFailed.
  ///
  /// In zh, this message translates to:
  /// **'读取模型列表失败：{detail}'**
  String settingsModelsFetchFailed(String detail);

  /// No description provided for @settingsReasoningEffortLabel.
  ///
  /// In zh, this message translates to:
  /// **'思考档位'**
  String get settingsReasoningEffortLabel;

  /// No description provided for @settingsReasoningEffortPrefix.
  ///
  /// In zh, this message translates to:
  /// **'思考档位：'**
  String get settingsReasoningEffortPrefix;

  /// No description provided for @reasoningEffortDefault.
  ///
  /// In zh, this message translates to:
  /// **'默认'**
  String get reasoningEffortDefault;

  /// No description provided for @reasoningEffortLow.
  ///
  /// In zh, this message translates to:
  /// **'低'**
  String get reasoningEffortLow;

  /// No description provided for @reasoningEffortMedium.
  ///
  /// In zh, this message translates to:
  /// **'中'**
  String get reasoningEffortMedium;

  /// No description provided for @reasoningEffortHigh.
  ///
  /// In zh, this message translates to:
  /// **'高'**
  String get reasoningEffortHigh;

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
  /// **'连接成功（{ms} 毫秒）：{preview}'**
  String settingsTestPassed(int ms, String preview);

  /// No description provided for @settingsTestFailed.
  ///
  /// In zh, this message translates to:
  /// **'连接未通过：{detail}'**
  String settingsTestFailed(String detail);

  /// No description provided for @settingsPrimaryParamsHeading.
  ///
  /// In zh, this message translates to:
  /// **'采样参数（可选）'**
  String get settingsPrimaryParamsHeading;

  /// No description provided for @settingsSectionAdvanced.
  ///
  /// In zh, this message translates to:
  /// **'进阶设置'**
  String get settingsSectionAdvanced;

  /// No description provided for @settingsSectionAdvancedLead.
  ///
  /// In zh, this message translates to:
  /// **'设置独立后台模型、应答格式与内置技能权限。'**
  String get settingsSectionAdvancedLead;

  /// No description provided for @settingsSeparateBookkeeper.
  ///
  /// In zh, this message translates to:
  /// **'使用独立后台模型'**
  String get settingsSeparateBookkeeper;

  /// No description provided for @settingsSeparateBookkeeperDesc.
  ///
  /// In zh, this message translates to:
  /// **'后台状态同步与轻量任务不携带聊天历史，可单独指定轻量模型。'**
  String get settingsSeparateBookkeeperDesc;

  /// No description provided for @settingsBookkeeperBaseUrl.
  ///
  /// In zh, this message translates to:
  /// **'后台模型 API Base URL'**
  String get settingsBookkeeperBaseUrl;

  /// No description provided for @settingsBookkeeperApiKey.
  ///
  /// In zh, this message translates to:
  /// **'后台模型 API Key'**
  String get settingsBookkeeperApiKey;

  /// No description provided for @settingsBookkeeperModel.
  ///
  /// In zh, this message translates to:
  /// **'后台模型名称'**
  String get settingsBookkeeperModel;

  /// No description provided for @settingsResponseModeLabel.
  ///
  /// In zh, this message translates to:
  /// **'后台模型应答格式'**
  String get settingsResponseModeLabel;

  /// No description provided for @settingsResponseModePromptJson.
  ///
  /// In zh, this message translates to:
  /// **'提示词要求 JSON（推荐）'**
  String get settingsResponseModePromptJson;

  /// No description provided for @settingsResponseModeJsonSchema.
  ///
  /// In zh, this message translates to:
  /// **'结构化输出 json_schema'**
  String get settingsResponseModeJsonSchema;

  /// No description provided for @settingsTemperatureLabel.
  ///
  /// In zh, this message translates to:
  /// **'采样温度（Temperature）'**
  String get settingsTemperatureLabel;

  /// No description provided for @settingsMaxTokensHint.
  ///
  /// In zh, this message translates to:
  /// **'留空由模型默认决定'**
  String get settingsMaxTokensHint;

  /// No description provided for @settingsMaxTokensLabel.
  ///
  /// In zh, this message translates to:
  /// **'最大输出长度（Max Tokens）'**
  String get settingsMaxTokensLabel;

  /// No description provided for @settingsSectionReading.
  ///
  /// In zh, this message translates to:
  /// **'阅读'**
  String get settingsSectionReading;

  /// No description provided for @settingsThemePresetLabel.
  ///
  /// In zh, this message translates to:
  /// **'主题风格'**
  String get settingsThemePresetLabel;

  /// No description provided for @settingsThemeModeLabel.
  ///
  /// In zh, this message translates to:
  /// **'外观模式'**
  String get settingsThemeModeLabel;

  /// No description provided for @settingsLanguageLabel.
  ///
  /// In zh, this message translates to:
  /// **'界面语言'**
  String get settingsLanguageLabel;

  /// No description provided for @settingsLanguageSystem.
  ///
  /// In zh, this message translates to:
  /// **'跟随系统'**
  String get settingsLanguageSystem;

  /// No description provided for @settingsLanguageEn.
  ///
  /// In zh, this message translates to:
  /// **'English'**
  String get settingsLanguageEn;

  /// No description provided for @settingsLanguageZh.
  ///
  /// In zh, this message translates to:
  /// **'简体中文'**
  String get settingsLanguageZh;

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
  /// **'秋雨落在青石巷口，灯笼的光在湿漉漉的瓦檐下轻轻摇晃。远处传来更鼓声，夜色渐深。'**
  String get settingsReadingPreviewText;

  /// No description provided for @settingsSectionDiagnostics.
  ///
  /// In zh, this message translates to:
  /// **'引擎诊断'**
  String get settingsSectionDiagnostics;

  /// No description provided for @settingsDiagnosticsSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'查看引擎状态并运行自检'**
  String get settingsDiagnosticsSubtitle;

  /// No description provided for @settingsOpenDiagnostics.
  ///
  /// In zh, this message translates to:
  /// **'打开诊断台'**
  String get settingsOpenDiagnostics;

  /// No description provided for @playMenuCanonize.
  ///
  /// In zh, this message translates to:
  /// **'导入聊天记录'**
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
  /// **'设定变更'**
  String get playTooltipGrowthInbox;

  /// No description provided for @playTooltipStateDrawer.
  ///
  /// In zh, this message translates to:
  /// **'当前状态'**
  String get playTooltipStateDrawer;

  /// No description provided for @playTooltipWorldViewer.
  ///
  /// In zh, this message translates to:
  /// **'世界'**
  String get playTooltipWorldViewer;

  /// No description provided for @playPlayerLabel.
  ///
  /// In zh, this message translates to:
  /// **'你'**
  String get playPlayerLabel;

  /// No description provided for @playOpeningTag.
  ///
  /// In zh, this message translates to:
  /// **'开场白'**
  String get playOpeningTag;

  /// No description provided for @playFloorTag.
  ///
  /// In zh, this message translates to:
  /// **'第 {floor} 轮'**
  String playFloorTag(int floor);

  /// No description provided for @playStreamingStatus.
  ///
  /// In zh, this message translates to:
  /// **'正在生成…'**
  String get playStreamingStatus;

  /// No description provided for @playBookkeepingStatus.
  ///
  /// In zh, this message translates to:
  /// **'正在更新状态…'**
  String get playBookkeepingStatus;

  /// No description provided for @playStopGeneration.
  ///
  /// In zh, this message translates to:
  /// **'停止'**
  String get playStopGeneration;

  /// No description provided for @playInputHint.
  ///
  /// In zh, this message translates to:
  /// **'输入行动或对话…'**
  String get playInputHint;

  /// No description provided for @playSendTooltip.
  ///
  /// In zh, this message translates to:
  /// **'发送'**
  String get playSendTooltip;

  /// No description provided for @playActionRegenerate.
  ///
  /// In zh, this message translates to:
  /// **'重新生成'**
  String get playActionRegenerate;

  /// No description provided for @playActionRollback.
  ///
  /// In zh, this message translates to:
  /// **'回退一轮'**
  String get playActionRollback;

  /// No description provided for @playRollbackConfirmTitle.
  ///
  /// In zh, this message translates to:
  /// **'回退至上一轮？'**
  String get playRollbackConfirmTitle;

  /// No description provided for @playRollbackConfirmBody.
  ///
  /// In zh, this message translates to:
  /// **'将撤回第 {floor} 轮的正文内容与本轮状态更新。'**
  String playRollbackConfirmBody(int floor);

  /// No description provided for @playRollbackWithGrowthLabel.
  ///
  /// In zh, this message translates to:
  /// **'同时撤回本轮新增的设定变更'**
  String get playRollbackWithGrowthLabel;

  /// No description provided for @playRollbackWithGrowthCountLabel.
  ///
  /// In zh, this message translates to:
  /// **'同时撤回本轮新增的设定变更（{count} 项）'**
  String playRollbackWithGrowthCountLabel(int count);

  /// No description provided for @playModelNotConfiguredTitle.
  ///
  /// In zh, this message translates to:
  /// **'尚未配置模型连接'**
  String get playModelNotConfiguredTitle;

  /// No description provided for @playModelNotConfiguredBody.
  ///
  /// In zh, this message translates to:
  /// **'可先浏览开场白、当前状态与世界设定；如需开始扮演，请先配置模型。'**
  String get playModelNotConfiguredBody;

  /// No description provided for @playOpeningGreetingSection.
  ///
  /// In zh, this message translates to:
  /// **'开场白'**
  String get playOpeningGreetingSection;

  /// No description provided for @playOpeningGreetingModePreset.
  ///
  /// In zh, this message translates to:
  /// **'预设'**
  String get playOpeningGreetingModePreset;

  /// No description provided for @playOpeningGreetingModeAi.
  ///
  /// In zh, this message translates to:
  /// **'AI 生成'**
  String get playOpeningGreetingModeAi;

  /// No description provided for @playOpeningGreetingModeCustom.
  ///
  /// In zh, this message translates to:
  /// **'自定'**
  String get playOpeningGreetingModeCustom;

  /// No description provided for @playOpeningGreetingFallbackNotice.
  ///
  /// In zh, this message translates to:
  /// **'当前方案未配置独立开场白，将展示方案概述；也可切换「AI 生成」创作第一幕。'**
  String get playOpeningGreetingFallbackNotice;

  /// No description provided for @playOpeningGreetingAiHintLabel.
  ///
  /// In zh, this message translates to:
  /// **'开场提示（可选）'**
  String get playOpeningGreetingAiHintLabel;

  /// No description provided for @playOpeningGreetingAiHintPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'例如：从雨夜入城写起，先描写街巷动静'**
  String get playOpeningGreetingAiHintPlaceholder;

  /// No description provided for @playOpeningGreetingCustomLabel.
  ///
  /// In zh, this message translates to:
  /// **'开场白正文'**
  String get playOpeningGreetingCustomLabel;

  /// No description provided for @playOpeningGreetingCustomHint.
  ///
  /// In zh, this message translates to:
  /// **'输入第一幕开场白正文…'**
  String get playOpeningGreetingCustomHint;

  /// No description provided for @playOpeningGreetingCustomRequired.
  ///
  /// In zh, this message translates to:
  /// **'请输入开场白正文'**
  String get playOpeningGreetingCustomRequired;

  /// No description provided for @playOpeningGenerateAction.
  ///
  /// In zh, this message translates to:
  /// **'生成开场白'**
  String get playOpeningGenerateAction;

  /// No description provided for @playOpeningEmptyHint.
  ///
  /// In zh, this message translates to:
  /// **'当前存档暂无开场白，可点击「生成开场白」或直接输入开始扮演。'**
  String get playOpeningEmptyHint;

  /// No description provided for @playGoConfigureModel.
  ///
  /// In zh, this message translates to:
  /// **'去配置模型'**
  String get playGoConfigureModel;

  /// No description provided for @playBookkeeperWarningPrefix.
  ///
  /// In zh, this message translates to:
  /// **'正文已保留，状态同步提示：'**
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

  /// No description provided for @playSavesRenameAction.
  ///
  /// In zh, this message translates to:
  /// **'重命名'**
  String get playSavesRenameAction;

  /// No description provided for @playSavesRenameDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'重命名存档'**
  String get playSavesRenameDialogTitle;

  /// No description provided for @playSavesNameRequired.
  ///
  /// In zh, this message translates to:
  /// **'请输入存档名称'**
  String get playSavesNameRequired;

  /// No description provided for @playSavesDeleteConfirmTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除存档'**
  String get playSavesDeleteConfirmTitle;

  /// No description provided for @playSavesDeleteConfirmBody.
  ///
  /// In zh, this message translates to:
  /// **'确认删除存档「{name}」？删除后不可恢复。'**
  String playSavesDeleteConfirmBody(String name);

  /// No description provided for @playSavesResetConfirmBody.
  ///
  /// In zh, this message translates to:
  /// **'「{name}」是当前仅有的存档，删除后将重置为新的默认存档。'**
  String playSavesResetConfirmBody(String name);

  /// No description provided for @growthSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'设定变更'**
  String get growthSheetTitle;

  /// No description provided for @growthSheetEmpty.
  ///
  /// In zh, this message translates to:
  /// **'当前没有待审阅的设定变更。开始互动后，新出场人物与地点会自动汇总于此。'**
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
  /// **'已修改'**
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

  /// No description provided for @growthAcceptAllAction.
  ///
  /// In zh, this message translates to:
  /// **'全部接受'**
  String get growthAcceptAllAction;

  /// No description provided for @growthAutoApproveSwitchLabel.
  ///
  /// In zh, this message translates to:
  /// **'自动通过'**
  String get growthAutoApproveSwitchLabel;

  /// No description provided for @growthInlineViewMore.
  ///
  /// In zh, this message translates to:
  /// **'查看其余 {count} 项'**
  String growthInlineViewMore(int count);

  /// No description provided for @growthActionEdit.
  ///
  /// In zh, this message translates to:
  /// **'编辑'**
  String get growthActionEdit;

  /// No description provided for @growthActionDiscard.
  ///
  /// In zh, this message translates to:
  /// **'丢弃'**
  String get growthActionDiscard;

  /// No description provided for @growthEditDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'编辑条目'**
  String get growthEditDialogTitle;

  /// No description provided for @growthEditFieldTitle.
  ///
  /// In zh, this message translates to:
  /// **'名称'**
  String get growthEditFieldTitle;

  /// No description provided for @growthEditFieldSummary.
  ///
  /// In zh, this message translates to:
  /// **'说明'**
  String get growthEditFieldSummary;

  /// No description provided for @stateDrawerTitle.
  ///
  /// In zh, this message translates to:
  /// **'当前状态'**
  String get stateDrawerTitle;

  /// No description provided for @stateDrawerReadonlyBadge.
  ///
  /// In zh, this message translates to:
  /// **'只读'**
  String get stateDrawerReadonlyBadge;

  /// No description provided for @stateSectionAnchor.
  ///
  /// In zh, this message translates to:
  /// **'当前时空'**
  String get stateSectionAnchor;

  /// No description provided for @stateLabelWorldline.
  ///
  /// In zh, this message translates to:
  /// **'故事线'**
  String get stateLabelWorldline;

  /// No description provided for @stateLabelWorldlineDefault.
  ///
  /// In zh, this message translates to:
  /// **'初始故事线'**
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
  /// **'出场角色'**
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
  /// **'本局变量'**
  String get stateSectionVariables;

  /// No description provided for @stateSectionHooks.
  ///
  /// In zh, this message translates to:
  /// **'活跃伏笔'**
  String get stateSectionHooks;

  /// No description provided for @stateSectionReceipts.
  ///
  /// In zh, this message translates to:
  /// **'近期记录'**
  String get stateSectionReceipts;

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
  /// **'全部故事线'**
  String get viewerAllWorldlines;

  /// No description provided for @viewerResetZoom.
  ///
  /// In zh, this message translates to:
  /// **'重置缩放'**
  String get viewerResetZoom;

  /// No description provided for @viewerLegendCurrent.
  ///
  /// In zh, this message translates to:
  /// **'当前节点'**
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
  /// **'当前作品尚无事件节点，随着扮演推进会自动记录。'**
  String get viewerEmptyTree;

  /// No description provided for @viewerEmptyCharacters.
  ///
  /// In zh, this message translates to:
  /// **'未找到匹配的角色档案'**
  String get viewerEmptyCharacters;

  /// No description provided for @viewerEmptySettings.
  ///
  /// In zh, this message translates to:
  /// **'未找到匹配的世界设定'**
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
  /// **'世界概况'**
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
  /// **'导入聊天记录'**
  String get canonizeDialogTitle;

  /// No description provided for @canonizeDialogSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'提取外部 .jsonl 聊天记录中的剧情进展，生成续章开局方案写入当前世界书。'**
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
  /// **'共提取 {floors} 轮（含世界树快照 {yggFloors} 轮）· 有效对话 {turns} 条'**
  String canonizePreviewSummary(int floors, int yggFloors, int turns);

  /// No description provided for @canonizePatchedFilesTitle.
  ///
  /// In zh, this message translates to:
  /// **'待写入文件（{count} 份）'**
  String canonizePatchedFilesTitle(int count);

  /// No description provided for @canonizeApplyAction.
  ///
  /// In zh, this message translates to:
  /// **'确认导入'**
  String get canonizeApplyAction;

  /// No description provided for @canonizeAppliedSuccess.
  ///
  /// In zh, this message translates to:
  /// **'已导入聊天记录，生成开局方案：{planId}'**
  String canonizeAppliedSuccess(String planId);

  /// No description provided for @libraryMenuEnterNovel.
  ///
  /// In zh, this message translates to:
  /// **'进入写作'**
  String get libraryMenuEnterNovel;

  /// No description provided for @libraryNovelChapterBadge.
  ///
  /// In zh, this message translates to:
  /// **'{count} 章'**
  String libraryNovelChapterBadge(int count);

  /// No description provided for @worldModePlay.
  ///
  /// In zh, this message translates to:
  /// **'扮演'**
  String get worldModePlay;

  /// No description provided for @worldModeNovel.
  ///
  /// In zh, this message translates to:
  /// **'写作'**
  String get worldModeNovel;

  /// No description provided for @novelTitleFallback.
  ///
  /// In zh, this message translates to:
  /// **'写作'**
  String get novelTitleFallback;

  /// No description provided for @novelDrawerTooltip.
  ///
  /// In zh, this message translates to:
  /// **'目录'**
  String get novelDrawerTooltip;

  /// No description provided for @novelModeEdit.
  ///
  /// In zh, this message translates to:
  /// **'编辑'**
  String get novelModeEdit;

  /// No description provided for @novelModePreview.
  ///
  /// In zh, this message translates to:
  /// **'阅读'**
  String get novelModePreview;

  /// No description provided for @novelEmptyTitle.
  ///
  /// In zh, this message translates to:
  /// **'暂无章节'**
  String get novelEmptyTitle;

  /// No description provided for @novelEmptyBody.
  ///
  /// In zh, this message translates to:
  /// **'稿件独立存放在作品内的正文目录中，不影响世界书校验与角色卡导出。'**
  String get novelEmptyBody;

  /// No description provided for @novelCreateFirstChapter.
  ///
  /// In zh, this message translates to:
  /// **'新建第一章'**
  String get novelCreateFirstChapter;

  /// No description provided for @novelChapterTitleHint.
  ///
  /// In zh, this message translates to:
  /// **'输入章节标题…'**
  String get novelChapterTitleHint;

  /// No description provided for @novelBodyHint.
  ///
  /// In zh, this message translates to:
  /// **'开始写作，支持 Markdown 格式。'**
  String get novelBodyHint;

  /// No description provided for @novelWordCount.
  ///
  /// In zh, this message translates to:
  /// **'{count} 字'**
  String novelWordCount(int count);

  /// No description provided for @novelStatusDraft.
  ///
  /// In zh, this message translates to:
  /// **'草稿'**
  String get novelStatusDraft;

  /// No description provided for @novelStatusPolishing.
  ///
  /// In zh, this message translates to:
  /// **'润色中'**
  String get novelStatusPolishing;

  /// No description provided for @novelStatusFinal.
  ///
  /// In zh, this message translates to:
  /// **'定稿'**
  String get novelStatusFinal;

  /// No description provided for @novelSaveStatusSaved.
  ///
  /// In zh, this message translates to:
  /// **'已自动保存'**
  String get novelSaveStatusSaved;

  /// No description provided for @novelSaveStatusSaving.
  ///
  /// In zh, this message translates to:
  /// **'保存中…'**
  String get novelSaveStatusSaving;

  /// No description provided for @novelAnchorEditTooltip.
  ///
  /// In zh, this message translates to:
  /// **'章节设定'**
  String get novelAnchorEditTooltip;

  /// No description provided for @novelAnchorOmniscient.
  ///
  /// In zh, this message translates to:
  /// **'全知视角'**
  String get novelAnchorOmniscient;

  /// No description provided for @novelAnchorPovLabel.
  ///
  /// In zh, this message translates to:
  /// **'视角：{name}'**
  String novelAnchorPovLabel(String name);

  /// No description provided for @novelAnchorTimeUnset.
  ///
  /// In zh, this message translates to:
  /// **'未设时间'**
  String get novelAnchorTimeUnset;

  /// No description provided for @novelSourceFloorTag.
  ///
  /// In zh, this message translates to:
  /// **'改编自第 {from}–{to} 轮'**
  String novelSourceFloorTag(int from, int to);

  /// No description provided for @novelToolPovContinue.
  ///
  /// In zh, this message translates to:
  /// **'续写'**
  String get novelToolPovContinue;

  /// No description provided for @novelToolContinueShort.
  ///
  /// In zh, this message translates to:
  /// **'续写'**
  String get novelToolContinueShort;

  /// No description provided for @novelToolConsistency.
  ///
  /// In zh, this message translates to:
  /// **'防吃书'**
  String get novelToolConsistency;

  /// No description provided for @novelToolWorldRef.
  ///
  /// In zh, this message translates to:
  /// **'世界参考'**
  String get novelToolWorldRef;

  /// No description provided for @novelToolExport.
  ///
  /// In zh, this message translates to:
  /// **'导出'**
  String get novelToolExport;

  /// No description provided for @novelStreamingBannerTitle.
  ///
  /// In zh, this message translates to:
  /// **'续写草稿（已屏蔽 {count} 项未来事件）'**
  String novelStreamingBannerTitle(int count);

  /// No description provided for @novelStreamingRunning.
  ///
  /// In zh, this message translates to:
  /// **'正在续写…'**
  String get novelStreamingRunning;

  /// No description provided for @novelStreamingAccept.
  ///
  /// In zh, this message translates to:
  /// **'追加到正文'**
  String get novelStreamingAccept;

  /// No description provided for @novelStreamingDiscard.
  ///
  /// In zh, this message translates to:
  /// **'丢弃'**
  String get novelStreamingDiscard;

  /// No description provided for @novelStreamingStop.
  ///
  /// In zh, this message translates to:
  /// **'停止'**
  String get novelStreamingStop;

  /// No description provided for @novelStreamingAppendedToast.
  ///
  /// In zh, this message translates to:
  /// **'已将续写草稿追加至正文'**
  String get novelStreamingAppendedToast;

  /// No description provided for @novelModelNotConfiguredBody.
  ///
  /// In zh, this message translates to:
  /// **'可随时写作、编辑章节设定并运行防吃书检查；如需使用续写、AI 校对或从扮演记录改编，请先配置模型。'**
  String get novelModelNotConfiguredBody;

  /// No description provided for @novelDrawerHeaderBookMeta.
  ///
  /// In zh, this message translates to:
  /// **'书目设置'**
  String get novelDrawerHeaderBookMeta;

  /// No description provided for @novelDrawerAdaptFromPlay.
  ///
  /// In zh, this message translates to:
  /// **'从扮演记录改编'**
  String get novelDrawerAdaptFromPlay;

  /// No description provided for @novelDrawerNewChapter.
  ///
  /// In zh, this message translates to:
  /// **'新建章节'**
  String get novelDrawerNewChapter;

  /// No description provided for @novelDrawerNewBranch.
  ///
  /// In zh, this message translates to:
  /// **'新建故事线'**
  String get novelDrawerNewBranch;

  /// No description provided for @novelDrawerEmptyBranch.
  ///
  /// In zh, this message translates to:
  /// **'暂无章节'**
  String get novelDrawerEmptyBranch;

  /// No description provided for @novelMenuRename.
  ///
  /// In zh, this message translates to:
  /// **'重命名'**
  String get novelMenuRename;

  /// No description provided for @novelMenuMoveUp.
  ///
  /// In zh, this message translates to:
  /// **'上移'**
  String get novelMenuMoveUp;

  /// No description provided for @novelMenuMoveDown.
  ///
  /// In zh, this message translates to:
  /// **'下移'**
  String get novelMenuMoveDown;

  /// No description provided for @novelMenuDelete.
  ///
  /// In zh, this message translates to:
  /// **'删除'**
  String get novelMenuDelete;

  /// No description provided for @novelDialogNewChapterTitle.
  ///
  /// In zh, this message translates to:
  /// **'新建章节'**
  String get novelDialogNewChapterTitle;

  /// No description provided for @novelDialogRenameChapterTitle.
  ///
  /// In zh, this message translates to:
  /// **'重命名章节'**
  String get novelDialogRenameChapterTitle;

  /// No description provided for @novelDialogChapterTitleLabel.
  ///
  /// In zh, this message translates to:
  /// **'章节标题'**
  String get novelDialogChapterTitleLabel;

  /// No description provided for @novelDialogChapterTitleHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：第一章 涿县榜文'**
  String get novelDialogChapterTitleHint;

  /// No description provided for @novelDialogDeleteChapterTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除章节？'**
  String get novelDialogDeleteChapterTitle;

  /// No description provided for @novelDialogDeleteChapterBody.
  ///
  /// In zh, this message translates to:
  /// **'将从正文目录永久移除《{title}》及其正文文件，不影响世界书本体。'**
  String novelDialogDeleteChapterBody(String title);

  /// No description provided for @novelDialogNewBranchTitle.
  ///
  /// In zh, this message translates to:
  /// **'新建故事线'**
  String get novelDialogNewBranchTitle;

  /// No description provided for @novelDialogEditBranchTitle.
  ///
  /// In zh, this message translates to:
  /// **'编辑故事线'**
  String get novelDialogEditBranchTitle;

  /// No description provided for @novelDialogBranchTitleLabel.
  ///
  /// In zh, this message translates to:
  /// **'故事线名称'**
  String get novelDialogBranchTitleLabel;

  /// No description provided for @novelDialogBranchTitleHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：假如桃园未结义'**
  String get novelDialogBranchTitleHint;

  /// No description provided for @novelDialogBranchPremiseLabel.
  ///
  /// In zh, this message translates to:
  /// **'分支前提'**
  String get novelDialogBranchPremiseLabel;

  /// No description provided for @novelDialogBranchPremiseHint.
  ///
  /// In zh, this message translates to:
  /// **'描述这条故事线的起始前提或关键转折…'**
  String get novelDialogBranchPremiseHint;

  /// No description provided for @novelDialogBranchBaseTimeLabel.
  ///
  /// In zh, this message translates to:
  /// **'分叉时间'**
  String get novelDialogBranchBaseTimeLabel;

  /// No description provided for @novelDialogBranchExcludeEventsLabel.
  ///
  /// In zh, this message translates to:
  /// **'排除事件（可选）'**
  String get novelDialogBranchExcludeEventsLabel;

  /// No description provided for @novelDialogDeleteBranchTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除故事线？'**
  String get novelDialogDeleteBranchTitle;

  /// No description provided for @novelDialogDeleteBranchBody.
  ///
  /// In zh, this message translates to:
  /// **'将删除故事线「{title}」及其下属全部章节。'**
  String novelDialogDeleteBranchBody(String title);

  /// No description provided for @novelDialogBookMetaTitle.
  ///
  /// In zh, this message translates to:
  /// **'书目设置'**
  String get novelDialogBookMetaTitle;

  /// No description provided for @novelDialogBookTitleLabel.
  ///
  /// In zh, this message translates to:
  /// **'书名'**
  String get novelDialogBookTitleLabel;

  /// No description provided for @novelDialogAuthorNoteLabel.
  ///
  /// In zh, this message translates to:
  /// **'作者注（导出书稿时附于卷首）'**
  String get novelDialogAuthorNoteLabel;

  /// No description provided for @novelDialogDefaultStyleLabel.
  ///
  /// In zh, this message translates to:
  /// **'默认写作风格指引'**
  String get novelDialogDefaultStyleLabel;

  /// No description provided for @novelAnchorSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'章节设定'**
  String get novelAnchorSheetTitle;

  /// No description provided for @novelAnchorFieldWorldline.
  ///
  /// In zh, this message translates to:
  /// **'故事线'**
  String get novelAnchorFieldWorldline;

  /// No description provided for @novelAnchorFieldTime.
  ///
  /// In zh, this message translates to:
  /// **'时间'**
  String get novelAnchorFieldTime;

  /// No description provided for @novelAnchorFieldEvent.
  ///
  /// In zh, this message translates to:
  /// **'关联事件（可选）'**
  String get novelAnchorFieldEvent;

  /// No description provided for @novelAnchorFieldPov.
  ///
  /// In zh, this message translates to:
  /// **'视角'**
  String get novelAnchorFieldPov;

  /// No description provided for @novelAnchorFieldTargetEvent.
  ///
  /// In zh, this message translates to:
  /// **'铺垫事件（可选）'**
  String get novelAnchorFieldTargetEvent;

  /// No description provided for @novelAnchorFieldOutline.
  ///
  /// In zh, this message translates to:
  /// **'场景大纲'**
  String get novelAnchorFieldOutline;

  /// No description provided for @novelAnchorFieldOutlineHint.
  ///
  /// In zh, this message translates to:
  /// **'简述本章起承转合、出场人物与核心冲突…'**
  String get novelAnchorFieldOutlineHint;

  /// No description provided for @novelAnchorOptionNone.
  ///
  /// In zh, this message translates to:
  /// **'不限定'**
  String get novelAnchorOptionNone;

  /// No description provided for @novelAnchorSaveAction.
  ///
  /// In zh, this message translates to:
  /// **'保存设定'**
  String get novelAnchorSaveAction;

  /// No description provided for @novelAnchorSavedToast.
  ///
  /// In zh, this message translates to:
  /// **'已保存章节设定'**
  String get novelAnchorSavedToast;

  /// No description provided for @novelCheckSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'防吃书'**
  String get novelCheckSheetTitle;

  /// No description provided for @novelCheckDeterministicHeader.
  ///
  /// In zh, this message translates to:
  /// **'规则检查'**
  String get novelCheckDeterministicHeader;

  /// No description provided for @novelCheckStatsSummary.
  ///
  /// In zh, this message translates to:
  /// **'已扫描 {events} 项未来事件与 {characters} 组角色档案'**
  String novelCheckStatsSummary(int events, int characters);

  /// No description provided for @novelCheckAllClearTitle.
  ///
  /// In zh, this message translates to:
  /// **'防吃书检查通过'**
  String get novelCheckAllClearTitle;

  /// No description provided for @novelCheckAllClearBody.
  ///
  /// In zh, this message translates to:
  /// **'当前正文未发现未来事件剧透、纪年倒错或角色状态冲突。'**
  String get novelCheckAllClearBody;

  /// No description provided for @novelCheckDeepHeader.
  ///
  /// In zh, this message translates to:
  /// **'AI 校对'**
  String get novelCheckDeepHeader;

  /// No description provided for @novelCheckRunDeepAction.
  ///
  /// In zh, this message translates to:
  /// **'运行 AI 校对'**
  String get novelCheckRunDeepAction;

  /// No description provided for @novelCheckDeepRunning.
  ///
  /// In zh, this message translates to:
  /// **'正在校对…'**
  String get novelCheckDeepRunning;

  /// No description provided for @novelCheckDeepEmpty.
  ///
  /// In zh, this message translates to:
  /// **'未发现明显的口吻走样或视角越界问题。'**
  String get novelCheckDeepEmpty;

  /// No description provided for @novelCheckEvidenceLabel.
  ///
  /// In zh, this message translates to:
  /// **'世界书依据'**
  String get novelCheckEvidenceLabel;

  /// No description provided for @novelCheckSuggestionLabel.
  ///
  /// In zh, this message translates to:
  /// **'修改建议'**
  String get novelCheckSuggestionLabel;

  /// No description provided for @novelCheckSeverityError.
  ///
  /// In zh, this message translates to:
  /// **'冲突'**
  String get novelCheckSeverityError;

  /// No description provided for @novelCheckSeverityWarning.
  ///
  /// In zh, this message translates to:
  /// **'提示'**
  String get novelCheckSeverityWarning;

  /// No description provided for @novelCheckSeverityInfo.
  ///
  /// In zh, this message translates to:
  /// **'建议'**
  String get novelCheckSeverityInfo;

  /// No description provided for @novelWorldRefTitle.
  ///
  /// In zh, this message translates to:
  /// **'世界参考（只读）'**
  String get novelWorldRefTitle;

  /// No description provided for @novelWorldRefZeroSpoilerBadge.
  ///
  /// In zh, this message translates to:
  /// **'已屏蔽 {count} 项未来事件'**
  String novelWorldRefZeroSpoilerBadge(int count);

  /// No description provided for @novelWorldRefCharactersTitle.
  ///
  /// In zh, this message translates to:
  /// **'当前视角可见人物'**
  String get novelWorldRefCharactersTitle;

  /// No description provided for @novelWorldRefEventsTitle.
  ///
  /// In zh, this message translates to:
  /// **'当前时间前已发生事件'**
  String get novelWorldRefEventsTitle;

  /// No description provided for @novelWorldRefPovTag.
  ///
  /// In zh, this message translates to:
  /// **'当前视角'**
  String get novelWorldRefPovTag;

  /// No description provided for @novelWorldRefParticipatedTag.
  ///
  /// In zh, this message translates to:
  /// **'视角亲历'**
  String get novelWorldRefParticipatedTag;

  /// No description provided for @novelWorldRefEmptyEvents.
  ///
  /// In zh, this message translates to:
  /// **'当前时间前暂无已发生事件'**
  String get novelWorldRefEmptyEvents;

  /// No description provided for @novelWorldRefEmptyChars.
  ///
  /// In zh, this message translates to:
  /// **'当前视角下暂无可见角色档案'**
  String get novelWorldRefEmptyChars;

  /// No description provided for @novelAdaptTitle.
  ///
  /// In zh, this message translates to:
  /// **'从扮演记录改编'**
  String get novelAdaptTitle;

  /// No description provided for @novelAdaptSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'选择扮演存档和轮次区间，整理分章草案后生成章节正文。'**
  String get novelAdaptSubtitle;

  /// No description provided for @novelAdaptSaveLabel.
  ///
  /// In zh, this message translates to:
  /// **'扮演存档'**
  String get novelAdaptSaveLabel;

  /// No description provided for @novelAdaptFromFloor.
  ///
  /// In zh, this message translates to:
  /// **'起始轮次'**
  String get novelAdaptFromFloor;

  /// No description provided for @novelAdaptToFloor.
  ///
  /// In zh, this message translates to:
  /// **'结束轮次'**
  String get novelAdaptToFloor;

  /// No description provided for @novelAdaptStylePresetLabel.
  ///
  /// In zh, this message translates to:
  /// **'文风预设'**
  String get novelAdaptStylePresetLabel;

  /// No description provided for @novelAdaptStyleLabel.
  ///
  /// In zh, this message translates to:
  /// **'文风要求（可选）'**
  String get novelAdaptStyleLabel;

  /// No description provided for @novelAdaptStyleHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：克制细腻、古风白话、紧凑悬疑'**
  String get novelAdaptStyleHint;

  /// No description provided for @novelAdaptPreviewPlanAction.
  ///
  /// In zh, this message translates to:
  /// **'生成分章草案'**
  String get novelAdaptPreviewPlanAction;

  /// No description provided for @novelAdaptPlanSectionTitle.
  ///
  /// In zh, this message translates to:
  /// **'分章草案'**
  String get novelAdaptPlanSectionTitle;

  /// No description provided for @novelAdaptSectionFloorSpan.
  ///
  /// In zh, this message translates to:
  /// **'第 {from}–{to} 轮 · 共 {count} 轮'**
  String novelAdaptSectionFloorSpan(int from, int to, int count);

  /// No description provided for @novelAdaptGenerateAction.
  ///
  /// In zh, this message translates to:
  /// **'生成章节'**
  String get novelAdaptGenerateAction;

  /// No description provided for @novelAdaptGenerating.
  ///
  /// In zh, this message translates to:
  /// **'正在生成章节…'**
  String get novelAdaptGenerating;

  /// No description provided for @novelAdaptCreatedToast.
  ///
  /// In zh, this message translates to:
  /// **'已生成章节：《{title}》'**
  String novelAdaptCreatedToast(String title);

  /// No description provided for @novelExportDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'导出书稿'**
  String get novelExportDialogTitle;

  /// No description provided for @novelExportScopeLabel.
  ///
  /// In zh, this message translates to:
  /// **'导出范围'**
  String get novelExportScopeLabel;

  /// No description provided for @novelExportScopeAll.
  ///
  /// In zh, this message translates to:
  /// **'全部故事线'**
  String get novelExportScopeAll;

  /// No description provided for @novelExportScopeCurrentChapter.
  ///
  /// In zh, this message translates to:
  /// **'仅当前章'**
  String get novelExportScopeCurrentChapter;

  /// No description provided for @novelExportFormatLabel.
  ///
  /// In zh, this message translates to:
  /// **'导出格式'**
  String get novelExportFormatLabel;

  /// No description provided for @novelExportFormatMd.
  ///
  /// In zh, this message translates to:
  /// **'Markdown'**
  String get novelExportFormatMd;

  /// No description provided for @novelExportFormatEpub.
  ///
  /// In zh, this message translates to:
  /// **'EPUB 3'**
  String get novelExportFormatEpub;

  /// No description provided for @novelExportFormatTxt.
  ///
  /// In zh, this message translates to:
  /// **'纯文本'**
  String get novelExportFormatTxt;

  /// No description provided for @novelExportAction.
  ///
  /// In zh, this message translates to:
  /// **'导出'**
  String get novelExportAction;

  /// No description provided for @novelExportSuccess.
  ///
  /// In zh, this message translates to:
  /// **'已导出 {chapters} 章（{kb} KB）至 {path}'**
  String novelExportSuccess(int chapters, String kb, String path);

  /// No description provided for @libraryRecentLocalFileCount.
  ///
  /// In zh, this message translates to:
  /// **'{count} 个文件'**
  String libraryRecentLocalFileCount(int count);

  /// No description provided for @libraryNewLocalDirLabel.
  ///
  /// In zh, this message translates to:
  /// **'使用指定目录'**
  String get libraryNewLocalDirLabel;

  /// No description provided for @libraryNewLocalDirHint.
  ///
  /// In zh, this message translates to:
  /// **'选择空目录或输入新建文件夹路径'**
  String get libraryNewLocalDirHint;

  /// No description provided for @libraryNewLocalPickDir.
  ///
  /// In zh, this message translates to:
  /// **'选择目录'**
  String get libraryNewLocalPickDir;

  /// No description provided for @libraryOpenLocalDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'选择作品目录'**
  String get libraryOpenLocalDialogTitle;

  /// No description provided for @ideSearchBoxPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'搜索文件或命令…'**
  String get ideSearchBoxPlaceholder;

  /// No description provided for @ideSearchShortcutHint.
  ///
  /// In zh, this message translates to:
  /// **'Ctrl+P'**
  String get ideSearchShortcutHint;

  /// No description provided for @ideToolInspectNow.
  ///
  /// In zh, this message translates to:
  /// **'重新校验'**
  String get ideToolInspectNow;

  /// No description provided for @ideToolNewEntity.
  ///
  /// In zh, this message translates to:
  /// **'新建设定…'**
  String get ideToolNewEntity;

  /// No description provided for @ideToolFormatPreview.
  ///
  /// In zh, this message translates to:
  /// **'批量格式化'**
  String get ideToolFormatPreview;

  /// No description provided for @ideToolMigratePreview.
  ///
  /// In zh, this message translates to:
  /// **'角色档案迁移'**
  String get ideToolMigratePreview;

  /// No description provided for @ideToolImportCard.
  ///
  /// In zh, this message translates to:
  /// **'导入角色卡…'**
  String get ideToolImportCard;

  /// No description provided for @ideToolExportPng.
  ///
  /// In zh, this message translates to:
  /// **'导出 .png 成品卡'**
  String get ideToolExportPng;

  /// No description provided for @ideToolExportZip.
  ///
  /// In zh, this message translates to:
  /// **'导出 .zip 世界包'**
  String get ideToolExportZip;

  /// No description provided for @ideExplorerTitle.
  ///
  /// In zh, this message translates to:
  /// **'文件'**
  String get ideExplorerTitle;

  /// No description provided for @ideExplorerFilterHint.
  ///
  /// In zh, this message translates to:
  /// **'筛选文件路径…'**
  String get ideExplorerFilterHint;

  /// No description provided for @ideExplorerNewEntityTooltip.
  ///
  /// In zh, this message translates to:
  /// **'新建设定'**
  String get ideExplorerNewEntityTooltip;

  /// No description provided for @ideExplorerRefreshTooltip.
  ///
  /// In zh, this message translates to:
  /// **'刷新文件列表'**
  String get ideExplorerRefreshTooltip;

  /// No description provided for @ideExplorerSectionWorldbook.
  ///
  /// In zh, this message translates to:
  /// **'世界书'**
  String get ideExplorerSectionWorldbook;

  /// No description provided for @ideExplorerSectionFace.
  ///
  /// In zh, this message translates to:
  /// **'卡面设置'**
  String get ideExplorerSectionFace;

  /// No description provided for @ideExplorerSectionAppearance.
  ///
  /// In zh, this message translates to:
  /// **'外观主题'**
  String get ideExplorerSectionAppearance;

  /// No description provided for @ideExplorerSectionNovel.
  ///
  /// In zh, this message translates to:
  /// **'写作稿件'**
  String get ideExplorerSectionNovel;

  /// No description provided for @ideExplorerEmptyFilter.
  ///
  /// In zh, this message translates to:
  /// **'未找到匹配的文件'**
  String get ideExplorerEmptyFilter;

  /// No description provided for @ideExplorerMenuNewHere.
  ///
  /// In zh, this message translates to:
  /// **'新建设定'**
  String get ideExplorerMenuNewHere;

  /// No description provided for @ideExplorerMenuRename.
  ///
  /// In zh, this message translates to:
  /// **'重命名'**
  String get ideExplorerMenuRename;

  /// No description provided for @ideExplorerMenuDelete.
  ///
  /// In zh, this message translates to:
  /// **'删除文件'**
  String get ideExplorerMenuDelete;

  /// No description provided for @ideExplorerMenuDiff.
  ///
  /// In zh, this message translates to:
  /// **'查看改动'**
  String get ideExplorerMenuDiff;

  /// No description provided for @ideViewYaml.
  ///
  /// In zh, this message translates to:
  /// **'YAML'**
  String get ideViewYaml;

  /// No description provided for @ideViewForm.
  ///
  /// In zh, this message translates to:
  /// **'表单'**
  String get ideViewForm;

  /// No description provided for @ideViewDiff.
  ///
  /// In zh, this message translates to:
  /// **'改动'**
  String get ideViewDiff;

  /// No description provided for @ideActionSoftWrap.
  ///
  /// In zh, this message translates to:
  /// **'自动换行'**
  String get ideActionSoftWrap;

  /// No description provided for @ideActionFormatFile.
  ///
  /// In zh, this message translates to:
  /// **'格式化'**
  String get ideActionFormatFile;

  /// No description provided for @ideActionSave.
  ///
  /// In zh, this message translates to:
  /// **'保存'**
  String get ideActionSave;

  /// No description provided for @ideActionSaved.
  ///
  /// In zh, this message translates to:
  /// **'已保存'**
  String get ideActionSaved;

  /// No description provided for @ideActionAutocomplete.
  ///
  /// In zh, this message translates to:
  /// **'引用补全'**
  String get ideActionAutocomplete;

  /// No description provided for @ideActionGotoDef.
  ///
  /// In zh, this message translates to:
  /// **'跳转定义'**
  String get ideActionGotoDef;

  /// No description provided for @ideExternalChangeBanner.
  ///
  /// In zh, this message translates to:
  /// **'该文件已在外部修改'**
  String get ideExternalChangeBanner;

  /// No description provided for @ideExternalReload.
  ///
  /// In zh, this message translates to:
  /// **'重新加载'**
  String get ideExternalReload;

  /// No description provided for @ideExternalKeep.
  ///
  /// In zh, this message translates to:
  /// **'保留当前编辑'**
  String get ideExternalKeep;

  /// No description provided for @ideExternalViewDiff.
  ///
  /// In zh, this message translates to:
  /// **'查看改动'**
  String get ideExternalViewDiff;

  /// No description provided for @ideFoldLinesIndicator.
  ///
  /// In zh, this message translates to:
  /// **'已折叠 {count} 行'**
  String ideFoldLinesIndicator(int count);

  /// No description provided for @ideYamlStatusLine.
  ///
  /// In zh, this message translates to:
  /// **'第 {line} 行 · 共 {total} 行'**
  String ideYamlStatusLine(int line, int total);

  /// No description provided for @ideAutocompleteTitle.
  ///
  /// In zh, this message translates to:
  /// **'引用补全'**
  String get ideAutocompleteTitle;

  /// No description provided for @ideAutocompleteEmpty.
  ///
  /// In zh, this message translates to:
  /// **'暂无匹配项'**
  String get ideAutocompleteEmpty;

  /// No description provided for @ideGotoDefNotFound.
  ///
  /// In zh, this message translates to:
  /// **'未找到「{token}」的定义'**
  String ideGotoDefNotFound(String token);

  /// No description provided for @ideFormExtraFieldsNotice.
  ///
  /// In zh, this message translates to:
  /// **'已保留 {count} 项扩展字段及文档头部注释，保存时保持原样。'**
  String ideFormExtraFieldsNotice(int count);

  /// No description provided for @ideFormUnsupportedTitle.
  ///
  /// In zh, this message translates to:
  /// **'当前文件不支持表单视图'**
  String get ideFormUnsupportedTitle;

  /// No description provided for @ideFormBackToYaml.
  ///
  /// In zh, this message translates to:
  /// **'返回 YAML 源码'**
  String get ideFormBackToYaml;

  /// No description provided for @ideFormAddItem.
  ///
  /// In zh, this message translates to:
  /// **'添加'**
  String get ideFormAddItem;

  /// No description provided for @ideFormPickRef.
  ///
  /// In zh, this message translates to:
  /// **'选取引用'**
  String get ideFormPickRef;

  /// No description provided for @ideFormListItemHint.
  ///
  /// In zh, this message translates to:
  /// **'输入新条目后按回车添加…'**
  String get ideFormListItemHint;

  /// No description provided for @ideFormYamlBlockHint.
  ///
  /// In zh, this message translates to:
  /// **'结构化 YAML 子块（保持标准 2 空格缩进）'**
  String get ideFormYamlBlockHint;

  /// No description provided for @ideDiffTitleDiskVsBuffer.
  ///
  /// In zh, this message translates to:
  /// **'已保存内容对比当前修改'**
  String get ideDiffTitleDiskVsBuffer;

  /// No description provided for @ideDiffTitleToolPreview.
  ///
  /// In zh, this message translates to:
  /// **'{tool} 变更预览：{path}'**
  String ideDiffTitleToolPreview(String tool, String path);

  /// No description provided for @ideDiffLeftDisk.
  ///
  /// In zh, this message translates to:
  /// **'已保存内容'**
  String get ideDiffLeftDisk;

  /// No description provided for @ideDiffRightBuffer.
  ///
  /// In zh, this message translates to:
  /// **'当前修改'**
  String get ideDiffRightBuffer;

  /// No description provided for @ideDiffLeftBefore.
  ///
  /// In zh, this message translates to:
  /// **'变更前'**
  String get ideDiffLeftBefore;

  /// No description provided for @ideDiffRightAfter.
  ///
  /// In zh, this message translates to:
  /// **'预览结果'**
  String get ideDiffRightAfter;

  /// No description provided for @ideDiffNoChanges.
  ///
  /// In zh, this message translates to:
  /// **'两份文本一致，暂无差异'**
  String get ideDiffNoChanges;

  /// No description provided for @ideDiffApplyChanges.
  ///
  /// In zh, this message translates to:
  /// **'应用变更'**
  String get ideDiffApplyChanges;

  /// No description provided for @ideDiffDiscardChanges.
  ///
  /// In zh, this message translates to:
  /// **'放弃未保存改动'**
  String get ideDiffDiscardChanges;

  /// No description provided for @ideDiffStats.
  ///
  /// In zh, this message translates to:
  /// **'+{added} / -{removed}'**
  String ideDiffStats(int added, int removed);

  /// No description provided for @ideTabDiagnostics.
  ///
  /// In zh, this message translates to:
  /// **'诊断'**
  String get ideTabDiagnostics;

  /// No description provided for @ideTabToolOutput.
  ///
  /// In zh, this message translates to:
  /// **'输出'**
  String get ideTabToolOutput;

  /// No description provided for @ideDiagFilterAll.
  ///
  /// In zh, this message translates to:
  /// **'全部'**
  String get ideDiagFilterAll;

  /// No description provided for @ideDiagFilterError.
  ///
  /// In zh, this message translates to:
  /// **'错误'**
  String get ideDiagFilterError;

  /// No description provided for @ideDiagFilterWarning.
  ///
  /// In zh, this message translates to:
  /// **'警告'**
  String get ideDiagFilterWarning;

  /// No description provided for @ideDiagFilterHint.
  ///
  /// In zh, this message translates to:
  /// **'提示'**
  String get ideDiagFilterHint;

  /// No description provided for @ideDiagGroupByFile.
  ///
  /// In zh, this message translates to:
  /// **'按文件'**
  String get ideDiagGroupByFile;

  /// No description provided for @ideDiagGroupBySeverity.
  ///
  /// In zh, this message translates to:
  /// **'按级别'**
  String get ideDiagGroupBySeverity;

  /// No description provided for @ideDiagSearchHint.
  ///
  /// In zh, this message translates to:
  /// **'筛选'**
  String get ideDiagSearchHint;

  /// No description provided for @ideDiagEmpty.
  ///
  /// In zh, this message translates to:
  /// **'当前筛选条件下没有问题。'**
  String get ideDiagEmpty;

  /// No description provided for @ideDiagSendToTerminal.
  ///
  /// In zh, this message translates to:
  /// **'发往终端'**
  String get ideDiagSendToTerminal;

  /// No description provided for @ideToolOutputEmpty.
  ///
  /// In zh, this message translates to:
  /// **'尚未运行格式化或迁移任务，可在「工具」面板发起预览。'**
  String get ideToolOutputEmpty;

  /// No description provided for @ideToolFormatName.
  ///
  /// In zh, this message translates to:
  /// **'批量格式化'**
  String get ideToolFormatName;

  /// No description provided for @ideToolMigrateName.
  ///
  /// In zh, this message translates to:
  /// **'角色档案迁移'**
  String get ideToolMigrateName;

  /// No description provided for @ideToolSummaryLine.
  ///
  /// In zh, this message translates to:
  /// **'扫描 {scanned} 项 · 变更 {changed} 个文件 · 异常 {errors} 项'**
  String ideToolSummaryLine(int scanned, int changed, int errors);

  /// No description provided for @ideToolApplyAll.
  ///
  /// In zh, this message translates to:
  /// **'应用全部变更'**
  String get ideToolApplyAll;

  /// No description provided for @ideToolAppliedBadge.
  ///
  /// In zh, this message translates to:
  /// **'已应用'**
  String get ideToolAppliedBadge;

  /// No description provided for @ideToolClear.
  ///
  /// In zh, this message translates to:
  /// **'清空'**
  String get ideToolClear;

  /// No description provided for @ideToolActionCreate.
  ///
  /// In zh, this message translates to:
  /// **'新增'**
  String get ideToolActionCreate;

  /// No description provided for @ideToolActionUpdate.
  ///
  /// In zh, this message translates to:
  /// **'改写'**
  String get ideToolActionUpdate;

  /// No description provided for @ideToolActionDelete.
  ///
  /// In zh, this message translates to:
  /// **'删除'**
  String get ideToolActionDelete;

  /// No description provided for @idePaletteSearchHint.
  ///
  /// In zh, this message translates to:
  /// **'输入文件名、设定名称或 > 命令…'**
  String get idePaletteSearchHint;

  /// No description provided for @idePaletteEmpty.
  ///
  /// In zh, this message translates to:
  /// **'未找到匹配的文件、设定或命令'**
  String get idePaletteEmpty;

  /// No description provided for @idePaletteKindFile.
  ///
  /// In zh, this message translates to:
  /// **'文件'**
  String get idePaletteKindFile;

  /// No description provided for @idePaletteKindCommand.
  ///
  /// In zh, this message translates to:
  /// **'命令'**
  String get idePaletteKindCommand;

  /// No description provided for @idePaletteHintKeys.
  ///
  /// In zh, this message translates to:
  /// **'↑↓ 导航，Enter 跳转，Esc 关闭'**
  String get idePaletteHintKeys;

  /// No description provided for @ideNewEntityDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'新建设定'**
  String get ideNewEntityDialogTitle;

  /// No description provided for @ideNewEntityKindLabel.
  ///
  /// In zh, this message translates to:
  /// **'设定类型'**
  String get ideNewEntityKindLabel;

  /// No description provided for @ideNewEntityIdLabel.
  ///
  /// In zh, this message translates to:
  /// **'标识'**
  String get ideNewEntityIdLabel;

  /// No description provided for @ideNewEntityIdHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：青岚渡、苏青、春雨初至'**
  String get ideNewEntityIdHint;

  /// No description provided for @ideNewEntityNameLabel.
  ///
  /// In zh, this message translates to:
  /// **'展示名称（可选）'**
  String get ideNewEntityNameLabel;

  /// No description provided for @ideNewEntityLibraryLabel.
  ///
  /// In zh, this message translates to:
  /// **'所属条目库'**
  String get ideNewEntityLibraryLabel;

  /// No description provided for @ideNewEntityGroupLabel.
  ///
  /// In zh, this message translates to:
  /// **'所属角色组 ID'**
  String get ideNewEntityGroupLabel;

  /// No description provided for @ideNewEntityCreateAction.
  ///
  /// In zh, this message translates to:
  /// **'创建'**
  String get ideNewEntityCreateAction;

  /// No description provided for @ideEntityKindEvent.
  ///
  /// In zh, this message translates to:
  /// **'事件'**
  String get ideEntityKindEvent;

  /// No description provided for @ideEntityKindChain.
  ///
  /// In zh, this message translates to:
  /// **'事件串'**
  String get ideEntityKindChain;

  /// No description provided for @ideEntityKindGroup.
  ///
  /// In zh, this message translates to:
  /// **'角色组'**
  String get ideEntityKindGroup;

  /// No description provided for @ideEntityKindProfile.
  ///
  /// In zh, this message translates to:
  /// **'角色档案'**
  String get ideEntityKindProfile;

  /// No description provided for @ideEntityKindEntry.
  ///
  /// In zh, this message translates to:
  /// **'条目'**
  String get ideEntityKindEntry;

  /// No description provided for @ideEntityKindWorldline.
  ///
  /// In zh, this message translates to:
  /// **'世界线'**
  String get ideEntityKindWorldline;

  /// No description provided for @ideEntityKindOpeningPlan.
  ///
  /// In zh, this message translates to:
  /// **'开局方案'**
  String get ideEntityKindOpeningPlan;

  /// No description provided for @ideEntityKindFace.
  ///
  /// In zh, this message translates to:
  /// **'卡面设置'**
  String get ideEntityKindFace;

  /// No description provided for @ideRenameDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'重命名文件'**
  String get ideRenameDialogTitle;

  /// No description provided for @ideRenamePathLabel.
  ///
  /// In zh, this message translates to:
  /// **'新路径'**
  String get ideRenamePathLabel;

  /// No description provided for @ideDeleteDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除文件？'**
  String get ideDeleteDialogTitle;

  /// No description provided for @ideDeleteDialogBody.
  ///
  /// In zh, this message translates to:
  /// **'将从作品目录永久移除「{path}」，此操作不可撤销。'**
  String ideDeleteDialogBody(String path);

  /// No description provided for @ideToastSaved.
  ///
  /// In zh, this message translates to:
  /// **'已保存 {path}'**
  String ideToastSaved(String path);

  /// No description provided for @ideToastCreated.
  ///
  /// In zh, this message translates to:
  /// **'已创建设定：{path}'**
  String ideToastCreated(String path);

  /// No description provided for @ideToastFormattedFile.
  ///
  /// In zh, this message translates to:
  /// **'已按规范格式化当前文件'**
  String get ideToastFormattedFile;

  /// No description provided for @ideToastBatchApplied.
  ///
  /// In zh, this message translates to:
  /// **'已写入 {count} 项变更并重新校验'**
  String ideToastBatchApplied(int count);

  /// No description provided for @ideToastImportedCard.
  ///
  /// In zh, this message translates to:
  /// **'已导入角色卡至当前目录（共 {count} 个文件）'**
  String ideToastImportedCard(int count);

  /// No description provided for @ideToastExported.
  ///
  /// In zh, this message translates to:
  /// **'已导出至 {path}（{kb} KB）'**
  String ideToastExported(String path, String kb);

  /// No description provided for @ideToastOperationError.
  ///
  /// In zh, this message translates to:
  /// **'操作失败：{detail}'**
  String ideToastOperationError(String detail);

  /// No description provided for @ideSearchShortcutHintMac.
  ///
  /// In zh, this message translates to:
  /// **'⌘P'**
  String get ideSearchShortcutHintMac;

  /// No description provided for @ideVisWorldTree.
  ///
  /// In zh, this message translates to:
  /// **'事件树'**
  String get ideVisWorldTree;

  /// No description provided for @ideVisRelationGraph.
  ///
  /// In zh, this message translates to:
  /// **'关系图'**
  String get ideVisRelationGraph;

  /// No description provided for @ideVisCharacterProfiles.
  ///
  /// In zh, this message translates to:
  /// **'角色档案'**
  String get ideVisCharacterProfiles;

  /// No description provided for @ideVisWhatIf.
  ///
  /// In zh, this message translates to:
  /// **'分支推演'**
  String get ideVisWhatIf;

  /// No description provided for @ideVisContextPreview.
  ///
  /// In zh, this message translates to:
  /// **'上下文预览'**
  String get ideVisContextPreview;

  /// No description provided for @ideVisRefresh.
  ///
  /// In zh, this message translates to:
  /// **'刷新视图'**
  String get ideVisRefresh;

  /// No description provided for @ideVisOpenSource.
  ///
  /// In zh, this message translates to:
  /// **'打开源码'**
  String get ideVisOpenSource;

  /// No description provided for @ideVisLoading.
  ///
  /// In zh, this message translates to:
  /// **'正在加载视图…'**
  String get ideVisLoading;

  /// No description provided for @ideVisEmpty.
  ///
  /// In zh, this message translates to:
  /// **'当前世界书暂无可展示的数据'**
  String get ideVisEmpty;

  /// No description provided for @ideVisAllWorldlines.
  ///
  /// In zh, this message translates to:
  /// **'全部故事线'**
  String get ideVisAllWorldlines;

  /// No description provided for @ideVisSearchEventsHint.
  ///
  /// In zh, this message translates to:
  /// **'搜索事件标题、ID 或参与者…'**
  String get ideVisSearchEventsHint;

  /// No description provided for @ideVisZoomFitAll.
  ///
  /// In zh, this message translates to:
  /// **'适应画布'**
  String get ideVisZoomFitAll;

  /// No description provided for @ideVisTreeStats.
  ///
  /// In zh, this message translates to:
  /// **'{nodes} 个事件 · {edges} 条关联'**
  String ideVisTreeStats(int nodes, int edges);

  /// No description provided for @ideVisNodeTimeRange.
  ///
  /// In zh, this message translates to:
  /// **'时间范围'**
  String get ideVisNodeTimeRange;

  /// No description provided for @ideVisNodeChain.
  ///
  /// In zh, this message translates to:
  /// **'所属事件串'**
  String get ideVisNodeChain;

  /// No description provided for @ideVisNodeSummary.
  ///
  /// In zh, this message translates to:
  /// **'事件概要'**
  String get ideVisNodeSummary;

  /// No description provided for @ideVisNodeBranches.
  ///
  /// In zh, this message translates to:
  /// **'事件分支（{count}）'**
  String ideVisNodeBranches(int count);

  /// No description provided for @ideVisNodeParticipants.
  ///
  /// In zh, this message translates to:
  /// **'核心参与者'**
  String get ideVisNodeParticipants;

  /// No description provided for @ideVisNodeLocations.
  ///
  /// In zh, this message translates to:
  /// **'发生地点'**
  String get ideVisNodeLocations;

  /// No description provided for @ideVisNodeUnreachable.
  ///
  /// In zh, this message translates to:
  /// **'当前条件下不可达'**
  String get ideVisNodeUnreachable;

  /// No description provided for @ideVisNodeDefaultBranch.
  ///
  /// In zh, this message translates to:
  /// **'默认'**
  String get ideVisNodeDefaultBranch;

  /// No description provided for @ideVisSelectNodePrompt.
  ///
  /// In zh, this message translates to:
  /// **'点击节点查看详情。'**
  String get ideVisSelectNodePrompt;

  /// No description provided for @ideVisRelSearchHint.
  ///
  /// In zh, this message translates to:
  /// **'搜索角色、势力、事件或地点…'**
  String get ideVisRelSearchHint;

  /// No description provided for @ideVisRelFilterAll.
  ///
  /// In zh, this message translates to:
  /// **'全部关系'**
  String get ideVisRelFilterAll;

  /// No description provided for @ideVisRelFilterCharacter.
  ///
  /// In zh, this message translates to:
  /// **'角色关系'**
  String get ideVisRelFilterCharacter;

  /// No description provided for @ideVisRelFilterCoOccur.
  ///
  /// In zh, this message translates to:
  /// **'同场共现'**
  String get ideVisRelFilterCoOccur;

  /// No description provided for @ideVisRelFilterEvent.
  ///
  /// In zh, this message translates to:
  /// **'事件参与'**
  String get ideVisRelFilterEvent;

  /// No description provided for @ideVisRelFilterAffiliation.
  ///
  /// In zh, this message translates to:
  /// **'归属关系'**
  String get ideVisRelFilterAffiliation;

  /// No description provided for @ideVisRelTypeGroup.
  ///
  /// In zh, this message translates to:
  /// **'角色组'**
  String get ideVisRelTypeGroup;

  /// No description provided for @ideVisRelTypeFaction.
  ///
  /// In zh, this message translates to:
  /// **'势力'**
  String get ideVisRelTypeFaction;

  /// No description provided for @ideVisRelTypeEvent.
  ///
  /// In zh, this message translates to:
  /// **'核心事件'**
  String get ideVisRelTypeEvent;

  /// No description provided for @ideVisRelTypeLocation.
  ///
  /// In zh, this message translates to:
  /// **'地点'**
  String get ideVisRelTypeLocation;

  /// No description provided for @ideVisRelFocusHint.
  ///
  /// In zh, this message translates to:
  /// **'聚焦：{name}（{count} 条直接关联）'**
  String ideVisRelFocusHint(String name, int count);

  /// No description provided for @ideVisRelClearFocus.
  ///
  /// In zh, this message translates to:
  /// **'取消聚焦'**
  String get ideVisRelClearFocus;

  /// No description provided for @ideVisRelNeighborsTitle.
  ///
  /// In zh, this message translates to:
  /// **'关联列表'**
  String get ideVisRelNeighborsTitle;

  /// No description provided for @ideVisCharSearchHint.
  ///
  /// In zh, this message translates to:
  /// **'搜索角色组名称、别名或分类…'**
  String get ideVisCharSearchHint;

  /// No description provided for @ideVisCharPeriodCount.
  ///
  /// In zh, this message translates to:
  /// **'{count} 个分期'**
  String ideVisCharPeriodCount(int count);

  /// No description provided for @ideVisCharGroupBasicTitle.
  ///
  /// In zh, this message translates to:
  /// **'基础信息'**
  String get ideVisCharGroupBasicTitle;

  /// No description provided for @ideVisCharVersionsTitle.
  ///
  /// In zh, this message translates to:
  /// **'角色版本'**
  String get ideVisCharVersionsTitle;

  /// No description provided for @ideVisCharTimelineTitle.
  ///
  /// In zh, this message translates to:
  /// **'分期时间轴'**
  String get ideVisCharTimelineTitle;

  /// No description provided for @ideVisCharDefaultBadge.
  ///
  /// In zh, this message translates to:
  /// **'默认分期'**
  String get ideVisCharDefaultBadge;

  /// No description provided for @ideVisCharOverrideBadge.
  ///
  /// In zh, this message translates to:
  /// **'分期变更'**
  String get ideVisCharOverrideBadge;

  /// No description provided for @ideVisCharConditionLabel.
  ///
  /// In zh, this message translates to:
  /// **'适用条件'**
  String get ideVisCharConditionLabel;

  /// No description provided for @ideVisCharEffectiveFieldsTitle.
  ///
  /// In zh, this message translates to:
  /// **'当前档案'**
  String get ideVisCharEffectiveFieldsTitle;

  /// No description provided for @ideVisCharDeltaTitle.
  ///
  /// In zh, this message translates to:
  /// **'较上期变化'**
  String get ideVisCharDeltaTitle;

  /// No description provided for @ideVisCharDeltaEmpty.
  ///
  /// In zh, this message translates to:
  /// **'较上期无变化'**
  String get ideVisCharDeltaEmpty;

  /// No description provided for @ideVisCharDeltaAdded.
  ///
  /// In zh, this message translates to:
  /// **'新增'**
  String get ideVisCharDeltaAdded;

  /// No description provided for @ideVisCharDeltaChanged.
  ///
  /// In zh, this message translates to:
  /// **'变更'**
  String get ideVisCharDeltaChanged;

  /// No description provided for @ideVisCharDeltaRemoved.
  ///
  /// In zh, this message translates to:
  /// **'移除'**
  String get ideVisCharDeltaRemoved;

  /// No description provided for @ideVisCharAbilitiesTitle.
  ///
  /// In zh, this message translates to:
  /// **'能力列表'**
  String get ideVisCharAbilitiesTitle;

  /// No description provided for @ideVisCharImpressionTitle.
  ///
  /// In zh, this message translates to:
  /// **'角色印象'**
  String get ideVisCharImpressionTitle;

  /// No description provided for @ideVisWhatIfControlTitle.
  ///
  /// In zh, this message translates to:
  /// **'推演设置'**
  String get ideVisWhatIfControlTitle;

  /// No description provided for @ideVisWhatIfWorldline.
  ///
  /// In zh, this message translates to:
  /// **'故事线'**
  String get ideVisWhatIfWorldline;

  /// No description provided for @ideVisWhatIfPlan.
  ///
  /// In zh, this message translates to:
  /// **'开局方案'**
  String get ideVisWhatIfPlan;

  /// No description provided for @ideVisWhatIfPlanDefault.
  ///
  /// In zh, this message translates to:
  /// **'默认（不指定方案）'**
  String get ideVisWhatIfPlanDefault;

  /// No description provided for @ideVisWhatIfExcluded.
  ///
  /// In zh, this message translates to:
  /// **'排除事件（设为未发生）'**
  String get ideVisWhatIfExcluded;

  /// No description provided for @ideVisWhatIfBranches.
  ///
  /// In zh, this message translates to:
  /// **'指定事件分支'**
  String get ideVisWhatIfBranches;

  /// No description provided for @ideVisWhatIfDisabledGroups.
  ///
  /// In zh, this message translates to:
  /// **'停用角色组'**
  String get ideVisWhatIfDisabledGroups;

  /// No description provided for @ideVisWhatIfRun.
  ///
  /// In zh, this message translates to:
  /// **'运行推演'**
  String get ideVisWhatIfRun;

  /// No description provided for @ideVisWhatIfReset.
  ///
  /// In zh, this message translates to:
  /// **'重置设置'**
  String get ideVisWhatIfReset;

  /// No description provided for @ideVisWhatIfAxisEnd.
  ///
  /// In zh, this message translates to:
  /// **'推演终点：{end}'**
  String ideVisWhatIfAxisEnd(String end);

  /// No description provided for @ideVisWhatIfStatRemoved.
  ///
  /// In zh, this message translates to:
  /// **'未发生 {count}'**
  String ideVisWhatIfStatRemoved(int count);

  /// No description provided for @ideVisWhatIfStatAdded.
  ///
  /// In zh, this message translates to:
  /// **'新发生 {count}'**
  String ideVisWhatIfStatAdded(int count);

  /// No description provided for @ideVisWhatIfStatBranch.
  ///
  /// In zh, this message translates to:
  /// **'分支改道 {count}'**
  String ideVisWhatIfStatBranch(int count);

  /// No description provided for @ideVisWhatIfStatStopped.
  ///
  /// In zh, this message translates to:
  /// **'停滞事件串 {count}'**
  String ideVisWhatIfStatStopped(int count);

  /// No description provided for @ideVisWhatIfStatChars.
  ///
  /// In zh, this message translates to:
  /// **'受影响角色 {count}'**
  String ideVisWhatIfStatChars(int count);

  /// No description provided for @ideVisWhatIfIdleNotice.
  ///
  /// In zh, this message translates to:
  /// **'调整推演条件后，点击「运行推演」查看结果。'**
  String get ideVisWhatIfIdleNotice;

  /// No description provided for @ideVisWhatIfNoDiff.
  ///
  /// In zh, this message translates to:
  /// **'当前推演与默认时间轴一致，可尝试排除事件、改选分支或停用角色组后再次运行。'**
  String get ideVisWhatIfNoDiff;

  /// No description provided for @ideVisWhatIfSectionRemoved.
  ///
  /// In zh, this message translates to:
  /// **'推演中未发生'**
  String get ideVisWhatIfSectionRemoved;

  /// No description provided for @ideVisWhatIfSectionAdded.
  ///
  /// In zh, this message translates to:
  /// **'推演新发生事件'**
  String get ideVisWhatIfSectionAdded;

  /// No description provided for @ideVisWhatIfSectionBranch.
  ///
  /// In zh, this message translates to:
  /// **'事件分支改变'**
  String get ideVisWhatIfSectionBranch;

  /// No description provided for @ideVisWhatIfSectionStopped.
  ///
  /// In zh, this message translates to:
  /// **'停滞的事件串'**
  String get ideVisWhatIfSectionStopped;

  /// No description provided for @ideVisWhatIfSectionChars.
  ///
  /// In zh, this message translates to:
  /// **'受影响角色'**
  String get ideVisWhatIfSectionChars;

  /// No description provided for @ideVisWhatIfSectionAnomalies.
  ///
  /// In zh, this message translates to:
  /// **'推演异常'**
  String get ideVisWhatIfSectionAnomalies;

  /// No description provided for @ideVisCtxControlTitle.
  ///
  /// In zh, this message translates to:
  /// **'预览设置'**
  String get ideVisCtxControlTitle;

  /// No description provided for @ideVisCtxTimeAnchor.
  ///
  /// In zh, this message translates to:
  /// **'时间（留空取默认）'**
  String get ideVisCtxTimeAnchor;

  /// No description provided for @ideVisCtxTimeHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：汉末0184年02月01日'**
  String get ideVisCtxTimeHint;

  /// No description provided for @ideVisCtxLocation.
  ///
  /// In zh, this message translates to:
  /// **'当前地点'**
  String get ideVisCtxLocation;

  /// No description provided for @ideVisCtxLocationAuto.
  ///
  /// In zh, this message translates to:
  /// **'自动（默认开局地点）'**
  String get ideVisCtxLocationAuto;

  /// No description provided for @ideVisCtxLocationFilter.
  ///
  /// In zh, this message translates to:
  /// **'按地点名称或 ID 筛选…'**
  String get ideVisCtxLocationFilter;

  /// No description provided for @ideVisCtxCharacterFilter.
  ///
  /// In zh, this message translates to:
  /// **'按角色名称、别名或 ID 筛选…'**
  String get ideVisCtxCharacterFilter;

  /// No description provided for @ideVisCtxFilterEmpty.
  ///
  /// In zh, this message translates to:
  /// **'没有匹配项'**
  String get ideVisCtxFilterEmpty;

  /// No description provided for @ideVisCtxPresentGroups.
  ///
  /// In zh, this message translates to:
  /// **'在场角色组'**
  String get ideVisCtxPresentGroups;

  /// No description provided for @ideVisCtxInputLabel.
  ///
  /// In zh, this message translates to:
  /// **'模拟玩家输入'**
  String get ideVisCtxInputLabel;

  /// No description provided for @ideVisCtxInputHint.
  ///
  /// In zh, this message translates to:
  /// **'输入一段对话或行动以触发关键词与角色提及…'**
  String get ideVisCtxInputHint;

  /// No description provided for @ideVisCtxBookkeeping.
  ///
  /// In zh, this message translates to:
  /// **'包含状态更新规则'**
  String get ideVisCtxBookkeeping;

  /// No description provided for @ideVisCtxRun.
  ///
  /// In zh, this message translates to:
  /// **'更新预览'**
  String get ideVisCtxRun;

  /// No description provided for @ideVisCtxIdleNotice.
  ///
  /// In zh, this message translates to:
  /// **'调整预览设置后，点击「更新预览」查看上下文预览。'**
  String get ideVisCtxIdleNotice;

  /// No description provided for @ideVisCtxTotalChars.
  ///
  /// In zh, this message translates to:
  /// **'总字符数：{count}'**
  String ideVisCtxTotalChars(int count);

  /// No description provided for @ideVisCtxSectionsTitle.
  ///
  /// In zh, this message translates to:
  /// **'各部分字符占比'**
  String get ideVisCtxSectionsTitle;

  /// No description provided for @ideVisCtxHitsTitle.
  ///
  /// In zh, this message translates to:
  /// **'命中明细'**
  String get ideVisCtxHitsTitle;

  /// No description provided for @ideVisCtxHitsExpand.
  ///
  /// In zh, this message translates to:
  /// **'展开全部'**
  String get ideVisCtxHitsExpand;

  /// No description provided for @ideVisCtxHitsCollapse.
  ///
  /// In zh, this message translates to:
  /// **'收起明细'**
  String get ideVisCtxHitsCollapse;

  /// No description provided for @ideVisCtxHitExperienced.
  ///
  /// In zh, this message translates to:
  /// **'已发生事件'**
  String get ideVisCtxHitExperienced;

  /// No description provided for @ideVisCtxHitCandidates.
  ///
  /// In zh, this message translates to:
  /// **'候选事件'**
  String get ideVisCtxHitCandidates;

  /// No description provided for @ideVisCtxHitCharacters.
  ///
  /// In zh, this message translates to:
  /// **'在场角色'**
  String get ideVisCtxHitCharacters;

  /// No description provided for @ideVisCtxHitEntries.
  ///
  /// In zh, this message translates to:
  /// **'命中条目'**
  String get ideVisCtxHitEntries;

  /// No description provided for @ideVisCtxRenderedTitle.
  ///
  /// In zh, this message translates to:
  /// **'上下文正文'**
  String get ideVisCtxRenderedTitle;

  /// No description provided for @ideVisCtxCopy.
  ///
  /// In zh, this message translates to:
  /// **'复制正文'**
  String get ideVisCtxCopy;

  /// No description provided for @ideVisCtxCopiedToast.
  ///
  /// In zh, this message translates to:
  /// **'已复制上下文正文至剪贴板'**
  String get ideVisCtxCopiedToast;

  /// No description provided for @ideTabTerminal.
  ///
  /// In zh, this message translates to:
  /// **'终端'**
  String get ideTabTerminal;

  /// No description provided for @ideTerminalNew.
  ///
  /// In zh, this message translates to:
  /// **'新建终端'**
  String get ideTerminalNew;

  /// No description provided for @ideTerminalClose.
  ///
  /// In zh, this message translates to:
  /// **'关闭终端'**
  String get ideTerminalClose;

  /// No description provided for @ideTerminalDockToRight.
  ///
  /// In zh, this message translates to:
  /// **'停靠至侧栏'**
  String get ideTerminalDockToRight;

  /// No description provided for @ideTerminalDockToBottom.
  ///
  /// In zh, this message translates to:
  /// **'停靠至底栏'**
  String get ideTerminalDockToBottom;

  /// No description provided for @ideTerminalEmpty.
  ///
  /// In zh, this message translates to:
  /// **'尚未启动终端，点击「新建终端」在作品文件夹中打开命令行。'**
  String get ideTerminalEmpty;

  /// No description provided for @ideTerminalSessionTitle.
  ///
  /// In zh, this message translates to:
  /// **'终端 {index}'**
  String ideTerminalSessionTitle(int index);

  /// No description provided for @ideTerminalSentDiagToast.
  ///
  /// In zh, this message translates to:
  /// **'已将诊断发送至终端：{rule}'**
  String ideTerminalSentDiagToast(String rule);

  /// No description provided for @idePlayReloadedToast.
  ///
  /// In zh, this message translates to:
  /// **'已重新加载最新世界书（{count} 份文件）'**
  String idePlayReloadedToast(int count);

  /// No description provided for @ideLocalModePreparing.
  ///
  /// In zh, this message translates to:
  /// **'正在加载工作台…'**
  String get ideLocalModePreparing;

  /// No description provided for @ideCmdOpenWorldTree.
  ///
  /// In zh, this message translates to:
  /// **'打开事件树'**
  String get ideCmdOpenWorldTree;

  /// No description provided for @ideCmdOpenRelationGraph.
  ///
  /// In zh, this message translates to:
  /// **'打开关系图'**
  String get ideCmdOpenRelationGraph;

  /// No description provided for @ideCmdOpenCharacterProfiles.
  ///
  /// In zh, this message translates to:
  /// **'打开角色档案'**
  String get ideCmdOpenCharacterProfiles;

  /// No description provided for @ideCmdOpenWhatIf.
  ///
  /// In zh, this message translates to:
  /// **'打开分支推演'**
  String get ideCmdOpenWhatIf;

  /// No description provided for @ideCmdOpenContextPreview.
  ///
  /// In zh, this message translates to:
  /// **'打开上下文预览'**
  String get ideCmdOpenContextPreview;

  /// No description provided for @ideCmdNewTerminal.
  ///
  /// In zh, this message translates to:
  /// **'终端：新建终端'**
  String get ideCmdNewTerminal;

  /// No description provided for @ideCmdHotReloadWorldbook.
  ///
  /// In zh, this message translates to:
  /// **'重新加载世界书'**
  String get ideCmdHotReloadWorldbook;

  /// No description provided for @ideWelcomeActionOpenLocalTitle.
  ///
  /// In zh, this message translates to:
  /// **'打开目录'**
  String get ideWelcomeActionOpenLocalTitle;

  /// No description provided for @ideWelcomeActionNewLocalTitle.
  ///
  /// In zh, this message translates to:
  /// **'新建作品'**
  String get ideWelcomeActionNewLocalTitle;

  /// No description provided for @ideWelcomeActionImportTitle.
  ///
  /// In zh, this message translates to:
  /// **'导入'**
  String get ideWelcomeActionImportTitle;

  /// No description provided for @ideWelcomeProjectsTitle.
  ///
  /// In zh, this message translates to:
  /// **'我的作品'**
  String get ideWelcomeProjectsTitle;

  /// No description provided for @ideBackToWelcome.
  ///
  /// In zh, this message translates to:
  /// **'返回欢迎页'**
  String get ideBackToWelcome;

  /// No description provided for @ideSwitchProjectTooltip.
  ///
  /// In zh, this message translates to:
  /// **'切换作品'**
  String get ideSwitchProjectTooltip;

  /// No description provided for @ideSwitchProjectOpenFolder.
  ///
  /// In zh, this message translates to:
  /// **'打开目录…'**
  String get ideSwitchProjectOpenFolder;

  /// No description provided for @idePlayHotReloadShort.
  ///
  /// In zh, this message translates to:
  /// **'重新加载世界书'**
  String get idePlayHotReloadShort;

  /// No description provided for @ideVisRelDenseLabelsHint.
  ///
  /// In zh, this message translates to:
  /// **'连线较多，可放大画布或悬停列表查看关系名称。'**
  String get ideVisRelDenseLabelsHint;

  /// No description provided for @wbRailNovel.
  ///
  /// In zh, this message translates to:
  /// **'写作'**
  String get wbRailNovel;

  /// No description provided for @wbRailPlay.
  ///
  /// In zh, this message translates to:
  /// **'扮演'**
  String get wbRailPlay;

  /// No description provided for @wbRailWorld.
  ///
  /// In zh, this message translates to:
  /// **'世界'**
  String get wbRailWorld;

  /// No description provided for @wbRailFiles.
  ///
  /// In zh, this message translates to:
  /// **'文件'**
  String get wbRailFiles;

  /// No description provided for @wbRailTools.
  ///
  /// In zh, this message translates to:
  /// **'工具'**
  String get wbRailTools;

  /// No description provided for @wbDrawerNovelTitle.
  ///
  /// In zh, this message translates to:
  /// **'写作目录'**
  String get wbDrawerNovelTitle;

  /// No description provided for @wbDrawerPlayTitle.
  ///
  /// In zh, this message translates to:
  /// **'扮演'**
  String get wbDrawerPlayTitle;

  /// No description provided for @wbDrawerPlaySectionSaves.
  ///
  /// In zh, this message translates to:
  /// **'存档'**
  String get wbDrawerPlaySectionSaves;

  /// No description provided for @wbDrawerWorldTitle.
  ///
  /// In zh, this message translates to:
  /// **'世界'**
  String get wbDrawerWorldTitle;

  /// No description provided for @wbDrawerWorldSplitRightTooltip.
  ///
  /// In zh, this message translates to:
  /// **'在分屏中打开'**
  String get wbDrawerWorldSplitRightTooltip;

  /// No description provided for @wbDrawerToolsTitle.
  ///
  /// In zh, this message translates to:
  /// **'工具'**
  String get wbDrawerToolsTitle;

  /// No description provided for @wbDrawerToolsSectionCheck.
  ///
  /// In zh, this message translates to:
  /// **'校验'**
  String get wbDrawerToolsSectionCheck;

  /// No description provided for @wbDrawerToolsSectionPackage.
  ///
  /// In zh, this message translates to:
  /// **'导入导出'**
  String get wbDrawerToolsSectionPackage;

  /// No description provided for @wbDrawerToolsSectionTerminal.
  ///
  /// In zh, this message translates to:
  /// **'终端'**
  String get wbDrawerToolsSectionTerminal;

  /// No description provided for @wbDrawerToolsOpenTerminal.
  ///
  /// In zh, this message translates to:
  /// **'切换底部终端'**
  String get wbDrawerToolsOpenTerminal;

  /// No description provided for @wbToggleLeftSidebar.
  ///
  /// In zh, this message translates to:
  /// **'切换左侧栏'**
  String get wbToggleLeftSidebar;

  /// No description provided for @wbToggleBottomPanel.
  ///
  /// In zh, this message translates to:
  /// **'切换底部面板'**
  String get wbToggleBottomPanel;

  /// No description provided for @wbStatusClean.
  ///
  /// In zh, this message translates to:
  /// **'0 错 · {hints} 提示'**
  String wbStatusClean(int hints);

  /// No description provided for @wbStatusErrors.
  ///
  /// In zh, this message translates to:
  /// **'{errors} 错 · {hints} 提示'**
  String wbStatusErrors(int errors, int hints);

  /// No description provided for @wbStatusUnsaved.
  ///
  /// In zh, this message translates to:
  /// **'{count} 未保存'**
  String wbStatusUnsaved(int count);

  /// No description provided for @wbStatusTerminal.
  ///
  /// In zh, this message translates to:
  /// **'终端'**
  String get wbStatusTerminal;

  /// No description provided for @wbStatusTerminalCount.
  ///
  /// In zh, this message translates to:
  /// **'终端（{count}）'**
  String wbStatusTerminalCount(int count);

  /// No description provided for @wbPaneSplitTooltip.
  ///
  /// In zh, this message translates to:
  /// **'拆分当前窗格'**
  String get wbPaneSplitTooltip;

  /// No description provided for @wbPaneSplitLabel.
  ///
  /// In zh, this message translates to:
  /// **'拆分'**
  String get wbPaneSplitLabel;

  /// No description provided for @wbPaneSplitRight.
  ///
  /// In zh, this message translates to:
  /// **'向右拆分'**
  String get wbPaneSplitRight;

  /// No description provided for @wbPaneSplitDown.
  ///
  /// In zh, this message translates to:
  /// **'向下拆分'**
  String get wbPaneSplitDown;

  /// No description provided for @wbPaneClosePane.
  ///
  /// In zh, this message translates to:
  /// **'关闭窗格'**
  String get wbPaneClosePane;

  /// No description provided for @wbTabMenuClose.
  ///
  /// In zh, this message translates to:
  /// **'关闭'**
  String get wbTabMenuClose;

  /// No description provided for @wbTabMenuCloseOthers.
  ///
  /// In zh, this message translates to:
  /// **'关闭其他'**
  String get wbTabMenuCloseOthers;

  /// No description provided for @wbTabMenuSplitRight.
  ///
  /// In zh, this message translates to:
  /// **'向右拆分'**
  String get wbTabMenuSplitRight;

  /// No description provided for @wbTabMenuSplitDown.
  ///
  /// In zh, this message translates to:
  /// **'向下拆分'**
  String get wbTabMenuSplitDown;

  /// No description provided for @wbTabMenuMoveToOtherPane.
  ///
  /// In zh, this message translates to:
  /// **'移至另一窗格'**
  String get wbTabMenuMoveToOtherPane;

  /// No description provided for @wbTabNovelTitle.
  ///
  /// In zh, this message translates to:
  /// **'写作'**
  String get wbTabNovelTitle;

  /// No description provided for @wbTabPlayTitle.
  ///
  /// In zh, this message translates to:
  /// **'扮演'**
  String get wbTabPlayTitle;

  /// No description provided for @wbPaneEmptyTitle.
  ///
  /// In zh, this message translates to:
  /// **'空窗格'**
  String get wbPaneEmptyTitle;

  /// No description provided for @wbPaneEmptyHint.
  ///
  /// In zh, this message translates to:
  /// **'从导航栏打开写作、扮演、世界或文件，或按 {shortcut} 搜索。'**
  String wbPaneEmptyHint(String shortcut);

  /// No description provided for @wbDropCenterHint.
  ///
  /// In zh, this message translates to:
  /// **'合入此窗格'**
  String get wbDropCenterHint;

  /// No description provided for @wbDropLeftHint.
  ///
  /// In zh, this message translates to:
  /// **'向左拆分'**
  String get wbDropLeftHint;

  /// No description provided for @wbDropRightHint.
  ///
  /// In zh, this message translates to:
  /// **'向右拆分'**
  String get wbDropRightHint;

  /// No description provided for @wbDropTopHint.
  ///
  /// In zh, this message translates to:
  /// **'向上拆分'**
  String get wbDropTopHint;

  /// No description provided for @wbDropBottomHint.
  ///
  /// In zh, this message translates to:
  /// **'向下拆分'**
  String get wbDropBottomHint;

  /// No description provided for @ideVisDensityPrefix.
  ///
  /// In zh, this message translates to:
  /// **'显示：'**
  String get ideVisDensityPrefix;

  /// No description provided for @ideVisDensityAutoShort.
  ///
  /// In zh, this message translates to:
  /// **'自动'**
  String get ideVisDensityAutoShort;

  /// No description provided for @ideVisDensityMicroShort.
  ///
  /// In zh, this message translates to:
  /// **'极简'**
  String get ideVisDensityMicroShort;

  /// No description provided for @ideVisDensityCompactShort.
  ///
  /// In zh, this message translates to:
  /// **'紧凑'**
  String get ideVisDensityCompactShort;

  /// No description provided for @ideVisDensityStandardShort.
  ///
  /// In zh, this message translates to:
  /// **'标准'**
  String get ideVisDensityStandardShort;

  /// No description provided for @ideVisDensityDetailShort.
  ///
  /// In zh, this message translates to:
  /// **'详细'**
  String get ideVisDensityDetailShort;

  /// No description provided for @ideVisZoomInTooltip.
  ///
  /// In zh, this message translates to:
  /// **'放大画布'**
  String get ideVisZoomInTooltip;

  /// No description provided for @ideVisZoomOutTooltip.
  ///
  /// In zh, this message translates to:
  /// **'缩小画布'**
  String get ideVisZoomOutTooltip;

  /// No description provided for @ideVisZoomFitShort.
  ///
  /// In zh, this message translates to:
  /// **'适应'**
  String get ideVisZoomFitShort;

  /// No description provided for @ideVisRelFilterPrefix.
  ///
  /// In zh, this message translates to:
  /// **'关系：'**
  String get ideVisRelFilterPrefix;

  /// No description provided for @ideDiagSeverityPrefix.
  ///
  /// In zh, this message translates to:
  /// **'级别：'**
  String get ideDiagSeverityPrefix;

  /// No description provided for @ideVisNarrowParams.
  ///
  /// In zh, this message translates to:
  /// **'设置'**
  String get ideVisNarrowParams;

  /// No description provided for @ideVisNarrowResults.
  ///
  /// In zh, this message translates to:
  /// **'结果'**
  String get ideVisNarrowResults;

  /// No description provided for @ideVisCharSelectPrefix.
  ///
  /// In zh, this message translates to:
  /// **'角色：'**
  String get ideVisCharSelectPrefix;

  /// No description provided for @menuAppAbout.
  ///
  /// In zh, this message translates to:
  /// **'关于 Yggdrasill'**
  String get menuAppAbout;

  /// No description provided for @menuAppSettings.
  ///
  /// In zh, this message translates to:
  /// **'设置…'**
  String get menuAppSettings;

  /// No description provided for @menuFile.
  ///
  /// In zh, this message translates to:
  /// **'文件'**
  String get menuFile;

  /// No description provided for @menuFileNewEntity.
  ///
  /// In zh, this message translates to:
  /// **'新建设定…'**
  String get menuFileNewEntity;

  /// No description provided for @menuFileSave.
  ///
  /// In zh, this message translates to:
  /// **'保存'**
  String get menuFileSave;

  /// No description provided for @menuFileCloseTab.
  ///
  /// In zh, this message translates to:
  /// **'关闭标签'**
  String get menuFileCloseTab;

  /// No description provided for @menuFileBackWelcome.
  ///
  /// In zh, this message translates to:
  /// **'返回欢迎页'**
  String get menuFileBackWelcome;

  /// No description provided for @menuEdit.
  ///
  /// In zh, this message translates to:
  /// **'编辑'**
  String get menuEdit;

  /// No description provided for @menuEditCommandPalette.
  ///
  /// In zh, this message translates to:
  /// **'命令面板…'**
  String get menuEditCommandPalette;

  /// No description provided for @menuEditFormatFile.
  ///
  /// In zh, this message translates to:
  /// **'格式化当前文件'**
  String get menuEditFormatFile;

  /// No description provided for @menuView.
  ///
  /// In zh, this message translates to:
  /// **'视图'**
  String get menuView;

  /// No description provided for @menuViewSplitRight.
  ///
  /// In zh, this message translates to:
  /// **'向右拆分窗格'**
  String get menuViewSplitRight;

  /// No description provided for @menuViewSplitDown.
  ///
  /// In zh, this message translates to:
  /// **'向下拆分窗格'**
  String get menuViewSplitDown;

  /// No description provided for @menuViewToggleSidebar.
  ///
  /// In zh, this message translates to:
  /// **'切换左侧栏'**
  String get menuViewToggleSidebar;

  /// No description provided for @menuViewToggleBottom.
  ///
  /// In zh, this message translates to:
  /// **'切换底部面板'**
  String get menuViewToggleBottom;

  /// No description provided for @menuViewToggleTheme.
  ///
  /// In zh, this message translates to:
  /// **'切换明暗主题'**
  String get menuViewToggleTheme;

  /// No description provided for @menuWindow.
  ///
  /// In zh, this message translates to:
  /// **'窗口'**
  String get menuWindow;

  /// No description provided for @menuWindowZoom.
  ///
  /// In zh, this message translates to:
  /// **'缩放窗口'**
  String get menuWindowZoom;

  /// No description provided for @aboutLicenseNotice.
  ///
  /// In zh, this message translates to:
  /// **'客户端与核心引擎采用 GNU AGPL-3.0-only 与商业双许可；你创作的作品与世界书版权归你本人所有。'**
  String get aboutLicenseNotice;

  /// No description provided for @settingsSectionAbout.
  ///
  /// In zh, this message translates to:
  /// **'关于'**
  String get settingsSectionAbout;

  /// No description provided for @novelStorylineDefault.
  ///
  /// In zh, this message translates to:
  /// **'初始故事线'**
  String get novelStorylineDefault;

  /// No description provided for @novelDrawerStorylinesSection.
  ///
  /// In zh, this message translates to:
  /// **'故事线'**
  String get novelDrawerStorylinesSection;

  /// No description provided for @novelExportScopeCurrentStoryline.
  ///
  /// In zh, this message translates to:
  /// **'当前故事线'**
  String get novelExportScopeCurrentStoryline;

  /// No description provided for @novelExportScopeStoryline.
  ///
  /// In zh, this message translates to:
  /// **'指定故事线：{title}'**
  String novelExportScopeStoryline(String title);

  /// No description provided for @ideWelcomeRemoveRecent.
  ///
  /// In zh, this message translates to:
  /// **'移出列表'**
  String get ideWelcomeRemoveRecent;

  /// No description provided for @wbToggleAgentPanel.
  ///
  /// In zh, this message translates to:
  /// **'切换 AI 助手'**
  String get wbToggleAgentPanel;

  /// No description provided for @menuViewToggleAgent.
  ///
  /// In zh, this message translates to:
  /// **'切换 AI 助手'**
  String get menuViewToggleAgent;

  /// No description provided for @agentPanelTitle.
  ///
  /// In zh, this message translates to:
  /// **'AI 助手'**
  String get agentPanelTitle;

  /// No description provided for @agentSkillsBtn.
  ///
  /// In zh, this message translates to:
  /// **'技能'**
  String get agentSkillsBtn;

  /// No description provided for @agentHistoryBtn.
  ///
  /// In zh, this message translates to:
  /// **'历史改动'**
  String get agentHistoryBtn;

  /// No description provided for @agentCollapseTooltip.
  ///
  /// In zh, this message translates to:
  /// **'收起面板'**
  String get agentCollapseTooltip;

  /// No description provided for @agentInputHint.
  ///
  /// In zh, this message translates to:
  /// **'输入指令…'**
  String get agentInputHint;

  /// No description provided for @agentSendTooltip.
  ///
  /// In zh, this message translates to:
  /// **'发送指令'**
  String get agentSendTooltip;

  /// No description provided for @agentStopAction.
  ///
  /// In zh, this message translates to:
  /// **'停止'**
  String get agentStopAction;

  /// No description provided for @agentRunningStatus.
  ///
  /// In zh, this message translates to:
  /// **'正在处理…'**
  String get agentRunningStatus;

  /// No description provided for @agentSubcallRunning.
  ///
  /// In zh, this message translates to:
  /// **'正在调用模型：{model}'**
  String agentSubcallRunning(String model);

  /// No description provided for @agentSubcallDone.
  ///
  /// In zh, this message translates to:
  /// **'模型调用完成：{model}'**
  String agentSubcallDone(String model);

  /// No description provided for @agentSubcallFailed.
  ///
  /// In zh, this message translates to:
  /// **'模型调用未通过：{model}'**
  String agentSubcallFailed(String model);

  /// No description provided for @agentSkillLoadedTag.
  ///
  /// In zh, this message translates to:
  /// **'已加载技能：{skill}'**
  String agentSkillLoadedTag(String skill);

  /// No description provided for @agentToolRunning.
  ///
  /// In zh, this message translates to:
  /// **'正在执行：{tool}'**
  String agentToolRunning(String tool);

  /// No description provided for @agentToolSuccess.
  ///
  /// In zh, this message translates to:
  /// **'已完成：{tool}'**
  String agentToolSuccess(String tool);

  /// No description provided for @agentToolFailed.
  ///
  /// In zh, this message translates to:
  /// **'未通过：{tool}'**
  String agentToolFailed(String tool);

  /// No description provided for @agentStepSummary.
  ///
  /// In zh, this message translates to:
  /// **'共执行 {steps} 步'**
  String agentStepSummary(int steps);

  /// No description provided for @agentStepLimitReached.
  ///
  /// In zh, this message translates to:
  /// **'已达步数上限，可继续发送指令推进。'**
  String get agentStepLimitReached;

  /// No description provided for @agentCancelledNotice.
  ///
  /// In zh, this message translates to:
  /// **'已停止本次对话。'**
  String get agentCancelledNotice;

  /// No description provided for @agentModelNotConfiguredBody.
  ///
  /// In zh, this message translates to:
  /// **'配置主力模型后，可在此直接调用内置技能、编辑世界书文件并审阅每轮改动。'**
  String get agentModelNotConfiguredBody;

  /// No description provided for @agentQuickStartHeading.
  ///
  /// In zh, this message translates to:
  /// **'快捷起步'**
  String get agentQuickStartHeading;

  /// No description provided for @agentQuickGroupWorld.
  ///
  /// In zh, this message translates to:
  /// **'构筑世界'**
  String get agentQuickGroupWorld;

  /// No description provided for @agentQuickGroupNovel.
  ///
  /// In zh, this message translates to:
  /// **'写作'**
  String get agentQuickGroupNovel;

  /// No description provided for @agentQuickGroupMap.
  ///
  /// In zh, this message translates to:
  /// **'空间地图'**
  String get agentQuickGroupMap;

  /// No description provided for @agentQuickPromptWorldCheck.
  ///
  /// In zh, this message translates to:
  /// **'检查当前作品的世界书，列出需要修复的问题并给出修改方案。'**
  String get agentQuickPromptWorldCheck;

  /// No description provided for @agentQuickPromptWorldRole.
  ///
  /// In zh, this message translates to:
  /// **'帮我构思一位新出场角色，并按规范创建对应的角色档案文件。'**
  String get agentQuickPromptWorldRole;

  /// No description provided for @agentQuickPromptNovelOutline.
  ///
  /// In zh, this message translates to:
  /// **'扫描当前写作目录，梳理下一章的场景梗概与出场人物安排。'**
  String get agentQuickPromptNovelOutline;

  /// No description provided for @agentQuickPromptNovelReview.
  ///
  /// In zh, this message translates to:
  /// **'对当前章节执行防吃书检查，指出时间线或人物设定的潜在矛盾。'**
  String get agentQuickPromptNovelReview;

  /// No description provided for @agentQuickPromptMapCheck.
  ///
  /// In zh, this message translates to:
  /// **'查看当前世界书的地点尺度与通道坐标，检查空间连接是否合理。'**
  String get agentQuickPromptMapCheck;

  /// No description provided for @agentQuickPromptMapBasemap.
  ///
  /// In zh, this message translates to:
  /// **'根据当前作品的地点坐标，规划并绘制一张静态 SVG 地形底图。'**
  String get agentQuickPromptMapBasemap;

  /// No description provided for @agentChangesCardTitle.
  ///
  /// In zh, this message translates to:
  /// **'本轮文件改动'**
  String get agentChangesCardTitle;

  /// No description provided for @agentChangesCountBadge.
  ///
  /// In zh, this message translates to:
  /// **'{count} 份文件'**
  String agentChangesCountBadge(int count);

  /// No description provided for @agentChangeKindCreated.
  ///
  /// In zh, this message translates to:
  /// **'新增'**
  String get agentChangeKindCreated;

  /// No description provided for @agentChangeKindModified.
  ///
  /// In zh, this message translates to:
  /// **'修改'**
  String get agentChangeKindModified;

  /// No description provided for @agentChangeKindDeleted.
  ///
  /// In zh, this message translates to:
  /// **'删除'**
  String get agentChangeKindDeleted;

  /// No description provided for @agentRollbackAction.
  ///
  /// In zh, this message translates to:
  /// **'撤销本轮改动'**
  String get agentRollbackAction;

  /// No description provided for @agentRolledBackBadge.
  ///
  /// In zh, this message translates to:
  /// **'已撤销'**
  String get agentRolledBackBadge;

  /// No description provided for @agentRollbackConfirmTitle.
  ///
  /// In zh, this message translates to:
  /// **'撤销本轮改动？'**
  String get agentRollbackConfirmTitle;

  /// No description provided for @agentRollbackConfirmBody.
  ///
  /// In zh, this message translates to:
  /// **'将把本轮改动的 {count} 份文件恢复至执行前内容。'**
  String agentRollbackConfirmBody(int count);

  /// No description provided for @agentRollbackSuccessToast.
  ///
  /// In zh, this message translates to:
  /// **'已撤销 {count} 份文件改动'**
  String agentRollbackSuccessToast(int count);

  /// No description provided for @agentHistorySheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'历史改动'**
  String get agentHistorySheetTitle;

  /// No description provided for @agentHistoryEmpty.
  ///
  /// In zh, this message translates to:
  /// **'当前作品尚无 AI 助手文件改动记录。'**
  String get agentHistoryEmpty;

  /// No description provided for @agentSkillsSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'技能'**
  String get agentSkillsSheetTitle;

  /// No description provided for @agentSkillsVersionBadge.
  ///
  /// In zh, this message translates to:
  /// **'版本 {tag} · {count} 项技能'**
  String agentSkillsVersionBadge(String tag, int count);

  /// No description provided for @agentSkillsOptionalTag.
  ///
  /// In zh, this message translates to:
  /// **'可选'**
  String get agentSkillsOptionalTag;

  /// No description provided for @agentSkillCatWorldbuildingTitle.
  ///
  /// In zh, this message translates to:
  /// **'世界构筑'**
  String get agentSkillCatWorldbuildingTitle;

  /// No description provided for @agentSkillCatWorldbuildingDesc.
  ///
  /// In zh, this message translates to:
  /// **'从零搭建或整理作品设定，建立角色、地点与事件脉络。'**
  String get agentSkillCatWorldbuildingDesc;

  /// No description provided for @agentSkillCatNovelTitle.
  ///
  /// In zh, this message translates to:
  /// **'写作'**
  String get agentSkillCatNovelTitle;

  /// No description provided for @agentSkillCatNovelDesc.
  ///
  /// In zh, this message translates to:
  /// **'按章与故事线推进正文写作，检查设定冲突并导出成书。'**
  String get agentSkillCatNovelDesc;

  /// No description provided for @agentSkillCatCardExportTitle.
  ///
  /// In zh, this message translates to:
  /// **'角色卡导出'**
  String get agentSkillCatCardExportTitle;

  /// No description provided for @agentSkillCatCardExportDesc.
  ///
  /// In zh, this message translates to:
  /// **'可选扩展，用于导入已有角色卡、定制外观并打包检查。'**
  String get agentSkillCatCardExportDesc;

  /// No description provided for @agentSkillGuideName.
  ///
  /// In zh, this message translates to:
  /// **'创作引导'**
  String get agentSkillGuideName;

  /// No description provided for @agentSkillGuideSummary.
  ///
  /// In zh, this message translates to:
  /// **'检查当前作品进度与缺口，引导选择合适的起步或整理步骤。'**
  String get agentSkillGuideSummary;

  /// No description provided for @agentSkillReadName.
  ///
  /// In zh, this message translates to:
  /// **'资料通读'**
  String get agentSkillReadName;

  /// No description provided for @agentSkillReadSummary.
  ///
  /// In zh, this message translates to:
  /// **'通读长篇素材或大纲，整理人物、地点、势力与时间清单。'**
  String get agentSkillReadSummary;

  /// No description provided for @agentSkillFoundationName.
  ///
  /// In zh, this message translates to:
  /// **'基础设定'**
  String get agentSkillFoundationName;

  /// No description provided for @agentSkillFoundationSummary.
  ///
  /// In zh, this message translates to:
  /// **'建立作品纪年、规则分类、常用变量与世界概况等基础文件。'**
  String get agentSkillFoundationSummary;

  /// No description provided for @agentSkillEntriesName.
  ///
  /// In zh, this message translates to:
  /// **'公共条目'**
  String get agentSkillEntriesName;

  /// No description provided for @agentSkillEntriesSummary.
  ///
  /// In zh, this message translates to:
  /// **'整理地点、势力、物品与能力等公共条目，保持一物一文件。'**
  String get agentSkillEntriesSummary;

  /// No description provided for @agentSkillSkeletonName.
  ///
  /// In zh, this message translates to:
  /// **'故事骨架'**
  String get agentSkillSkeletonName;

  /// No description provided for @agentSkillSkeletonSummary.
  ///
  /// In zh, this message translates to:
  /// **'搭建角色分组、事件因果关系、故事线与开局方案。'**
  String get agentSkillSkeletonSummary;

  /// No description provided for @agentSkillProfileName.
  ///
  /// In zh, this message translates to:
  /// **'角色档案'**
  String get agentSkillProfileName;

  /// No description provided for @agentSkillProfileSummary.
  ///
  /// In zh, this message translates to:
  /// **'按阶段编写角色基本信息与人物关系，保持当前阶段视角一致。'**
  String get agentSkillProfileSummary;

  /// No description provided for @agentSkillScenesName.
  ///
  /// In zh, this message translates to:
  /// **'事件正文'**
  String get agentSkillScenesName;

  /// No description provided for @agentSkillScenesSummary.
  ///
  /// In zh, this message translates to:
  /// **'补充事件详细经过、人物位置与经典对白，完善场景细节。'**
  String get agentSkillScenesSummary;

  /// No description provided for @agentSkillEditName.
  ///
  /// In zh, this message translates to:
  /// **'局部修订'**
  String get agentSkillEditName;

  /// No description provided for @agentSkillEditSummary.
  ///
  /// In zh, this message translates to:
  /// **'按改动影响范围局部修改既有设定或正文，并执行必要校验。'**
  String get agentSkillEditSummary;

  /// No description provided for @agentSkillNovelName.
  ///
  /// In zh, this message translates to:
  /// **'写作'**
  String get agentSkillNovelName;

  /// No description provided for @agentSkillNovelSummary.
  ///
  /// In zh, this message translates to:
  /// **'编排章节与分支故事线，按当前角色视角续写、检查并导出。'**
  String get agentSkillNovelSummary;

  /// No description provided for @agentSkillMigrateName.
  ///
  /// In zh, this message translates to:
  /// **'角色卡迁移'**
  String get agentSkillMigrateName;

  /// No description provided for @agentSkillMigrateSummary.
  ///
  /// In zh, this message translates to:
  /// **'将已有角色卡或独立世界书拆解整理为当前作品设定目录。'**
  String get agentSkillMigrateSummary;

  /// No description provided for @agentSkillThemeName.
  ///
  /// In zh, this message translates to:
  /// **'外观定制'**
  String get agentSkillThemeName;

  /// No description provided for @agentSkillThemeSummary.
  ///
  /// In zh, this message translates to:
  /// **'为导出角色卡配置界面配色与样式，并支持本地多端预览。'**
  String get agentSkillThemeSummary;

  /// No description provided for @agentSkillPackName.
  ///
  /// In zh, this message translates to:
  /// **'角色卡打包'**
  String get agentSkillPackName;

  /// No description provided for @agentSkillPackSummary.
  ///
  /// In zh, this message translates to:
  /// **'确认卡面信息后离线打包角色卡文件，并核对输出完整性。'**
  String get agentSkillPackSummary;

  /// No description provided for @agentSkillPlaytestName.
  ///
  /// In zh, this message translates to:
  /// **'角色卡检查'**
  String get agentSkillPlaytestName;

  /// No description provided for @agentSkillPlaytestSummary.
  ///
  /// In zh, this message translates to:
  /// **'离线检查已打包的角色卡，验证触发条件与基础运行状态。'**
  String get agentSkillPlaytestSummary;

  /// No description provided for @agentSkillCanonizeName.
  ///
  /// In zh, this message translates to:
  /// **'导入聊天记录'**
  String get agentSkillCanonizeName;

  /// No description provided for @agentSkillCanonizeSummary.
  ///
  /// In zh, this message translates to:
  /// **'从外部聊天记录中提取新事件与人物变化，经确认后写入设定。'**
  String get agentSkillCanonizeSummary;

  /// No description provided for @agentSkillMapName.
  ///
  /// In zh, this message translates to:
  /// **'空间地图'**
  String get agentSkillMapName;

  /// No description provided for @agentSkillMapSummary.
  ///
  /// In zh, this message translates to:
  /// **'规划物理尺度、地点坐标与通道，测距核验并绘制对齐的静态安全 SVG 底图。'**
  String get agentSkillMapSummary;

  /// No description provided for @agentModelUnset.
  ///
  /// In zh, this message translates to:
  /// **'未选择模型'**
  String get agentModelUnset;

  /// No description provided for @agentModelRefreshAction.
  ///
  /// In zh, this message translates to:
  /// **'刷新模型列表'**
  String get agentModelRefreshAction;

  /// No description provided for @agentModelDropdownTooltip.
  ///
  /// In zh, this message translates to:
  /// **'切换当前模型'**
  String get agentModelDropdownTooltip;

  /// No description provided for @agentEffortDropdownTooltip.
  ///
  /// In zh, this message translates to:
  /// **'切换思考档位'**
  String get agentEffortDropdownTooltip;

  /// No description provided for @agentToolNameReadFile.
  ///
  /// In zh, this message translates to:
  /// **'读取文件'**
  String get agentToolNameReadFile;

  /// No description provided for @agentToolNameWriteFile.
  ///
  /// In zh, this message translates to:
  /// **'写入文件'**
  String get agentToolNameWriteFile;

  /// No description provided for @agentToolNameEditFile.
  ///
  /// In zh, this message translates to:
  /// **'编辑文件'**
  String get agentToolNameEditFile;

  /// No description provided for @agentToolNameDeleteFile.
  ///
  /// In zh, this message translates to:
  /// **'删除文件'**
  String get agentToolNameDeleteFile;

  /// No description provided for @agentToolNameListFiles.
  ///
  /// In zh, this message translates to:
  /// **'列出文件'**
  String get agentToolNameListFiles;

  /// No description provided for @agentToolNameSearchFiles.
  ///
  /// In zh, this message translates to:
  /// **'检索文件'**
  String get agentToolNameSearchFiles;

  /// No description provided for @agentToolNameListSkills.
  ///
  /// In zh, this message translates to:
  /// **'查看技能目录'**
  String get agentToolNameListSkills;

  /// No description provided for @agentToolNameLoadSkill.
  ///
  /// In zh, this message translates to:
  /// **'加载技能说明'**
  String get agentToolNameLoadSkill;

  /// No description provided for @agentToolNameCheck.
  ///
  /// In zh, this message translates to:
  /// **'世界书校验'**
  String get agentToolNameCheck;

  /// No description provided for @agentToolNameStatus.
  ///
  /// In zh, this message translates to:
  /// **'检查作品进度'**
  String get agentToolNameStatus;

  /// No description provided for @agentToolNameContext.
  ///
  /// In zh, this message translates to:
  /// **'预览上下文'**
  String get agentToolNameContext;

  /// No description provided for @agentToolNameWhatIf.
  ///
  /// In zh, this message translates to:
  /// **'推演事件分支'**
  String get agentToolNameWhatIf;

  /// No description provided for @agentToolNameTree.
  ///
  /// In zh, this message translates to:
  /// **'生成事件树'**
  String get agentToolNameTree;

  /// No description provided for @agentToolNameFormat.
  ///
  /// In zh, this message translates to:
  /// **'规范化格式'**
  String get agentToolNameFormat;

  /// No description provided for @agentToolNameMigrate.
  ///
  /// In zh, this message translates to:
  /// **'迁移角色档案'**
  String get agentToolNameMigrate;

  /// No description provided for @agentToolNameNovel.
  ///
  /// In zh, this message translates to:
  /// **'操作写作稿件'**
  String get agentToolNameNovel;

  /// No description provided for @agentToolNamePack.
  ///
  /// In zh, this message translates to:
  /// **'打包角色卡'**
  String get agentToolNamePack;

  /// No description provided for @agentToolNameSubcall.
  ///
  /// In zh, this message translates to:
  /// **'调用辅助模型'**
  String get agentToolNameSubcall;

  /// No description provided for @novelToolSync.
  ///
  /// In zh, this message translates to:
  /// **'同步设定'**
  String get novelToolSync;

  /// No description provided for @novelToolPlayFromChapter.
  ///
  /// In zh, this message translates to:
  /// **'从本章扮演'**
  String get novelToolPlayFromChapter;

  /// No description provided for @novelAccountedBadge.
  ///
  /// In zh, this message translates to:
  /// **'已同步'**
  String get novelAccountedBadge;

  /// No description provided for @novelSyncSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'同步设定'**
  String get novelSyncSheetTitle;

  /// No description provided for @novelSyncReadyNotice.
  ///
  /// In zh, this message translates to:
  /// **'将使用当前模型「{model}」提取本章新增或变更的世界书设定，经确认后再写入。'**
  String novelSyncReadyNotice(String model);

  /// No description provided for @novelSyncStartAction.
  ///
  /// In zh, this message translates to:
  /// **'开始同步'**
  String get novelSyncStartAction;

  /// No description provided for @novelSyncExtracting.
  ///
  /// In zh, this message translates to:
  /// **'正在整理本章设定变更…'**
  String get novelSyncExtracting;

  /// No description provided for @novelSyncValidating.
  ///
  /// In zh, this message translates to:
  /// **'正在校验提案并生成预览…'**
  String get novelSyncValidating;

  /// No description provided for @novelSyncApplying.
  ///
  /// In zh, this message translates to:
  /// **'正在写入世界书并标记本章…'**
  String get novelSyncApplying;

  /// No description provided for @novelSyncRetryExtract.
  ///
  /// In zh, this message translates to:
  /// **'重新整理'**
  String get novelSyncRetryExtract;

  /// No description provided for @novelSyncApplyAction.
  ///
  /// In zh, this message translates to:
  /// **'确认更新世界书'**
  String get novelSyncApplyAction;

  /// No description provided for @novelSyncEmptyProposal.
  ///
  /// In zh, this message translates to:
  /// **'本章正文未发现需要新增或更新的世界书事实。'**
  String get novelSyncEmptyProposal;

  /// No description provided for @novelSyncCheckPassedBadge.
  ///
  /// In zh, this message translates to:
  /// **'世界书校验 0 错'**
  String get novelSyncCheckPassedBadge;

  /// No description provided for @novelSyncSectionRoles.
  ///
  /// In zh, this message translates to:
  /// **'新增角色'**
  String get novelSyncSectionRoles;

  /// No description provided for @novelSyncSectionEntries.
  ///
  /// In zh, this message translates to:
  /// **'新增条目'**
  String get novelSyncSectionEntries;

  /// No description provided for @novelSyncSectionEvents.
  ///
  /// In zh, this message translates to:
  /// **'动态事件'**
  String get novelSyncSectionEvents;

  /// No description provided for @novelSyncSectionConfirm.
  ///
  /// In zh, this message translates to:
  /// **'确认事件'**
  String get novelSyncSectionConfirm;

  /// No description provided for @novelSyncSectionFiles.
  ///
  /// In zh, this message translates to:
  /// **'待写入文件（{count} 份）'**
  String novelSyncSectionFiles(int count);

  /// No description provided for @novelSyncAppliedToast.
  ///
  /// In zh, this message translates to:
  /// **'已同步设定并写入 {count} 份文件'**
  String novelSyncAppliedToast(int count);

  /// No description provided for @novelSyncNoModelNotice.
  ///
  /// In zh, this message translates to:
  /// **'请先设置主力模型，再执行同步设定。'**
  String get novelSyncNoModelNotice;

  /// No description provided for @novelStartPlaySuccessToast.
  ///
  /// In zh, this message translates to:
  /// **'已基于本章创建扮演存档：{name}'**
  String novelStartPlaySuccessToast(String name);

  /// No description provided for @novelStartPlayDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'从本章开始扮演'**
  String get novelStartPlayDialogTitle;

  /// No description provided for @novelStartPlaySaveNameLabel.
  ///
  /// In zh, this message translates to:
  /// **'存档名称（可选）'**
  String get novelStartPlaySaveNameLabel;

  /// No description provided for @novelStartPlaySaveNameHint.
  ///
  /// In zh, this message translates to:
  /// **'留空默认以章节标题命名'**
  String get novelStartPlaySaveNameHint;

  /// No description provided for @novelStartPlayConfirmAction.
  ///
  /// In zh, this message translates to:
  /// **'开始扮演'**
  String get novelStartPlayConfirmAction;

  /// No description provided for @settingsProviderPresetTooltip.
  ///
  /// In zh, this message translates to:
  /// **'选择常用服务商'**
  String get settingsProviderPresetTooltip;

  /// No description provided for @providerPresetDeepSeek.
  ///
  /// In zh, this message translates to:
  /// **'DeepSeek'**
  String get providerPresetDeepSeek;

  /// No description provided for @providerPresetMiniMax.
  ///
  /// In zh, this message translates to:
  /// **'MiniMax'**
  String get providerPresetMiniMax;

  /// No description provided for @providerPresetGoogleAiStudio.
  ///
  /// In zh, this message translates to:
  /// **'Google AI Studio'**
  String get providerPresetGoogleAiStudio;

  /// No description provided for @providerPresetOpenAi.
  ///
  /// In zh, this message translates to:
  /// **'OpenAI'**
  String get providerPresetOpenAi;

  /// No description provided for @providerPresetOpenRouter.
  ///
  /// In zh, this message translates to:
  /// **'OpenRouter'**
  String get providerPresetOpenRouter;

  /// No description provided for @providerPresetSiliconFlow.
  ///
  /// In zh, this message translates to:
  /// **'硅基流动'**
  String get providerPresetSiliconFlow;

  /// No description provided for @settingsOnboardingAction.
  ///
  /// In zh, this message translates to:
  /// **'新手引导'**
  String get settingsOnboardingAction;

  /// No description provided for @onboardingStepProgress.
  ///
  /// In zh, this message translates to:
  /// **'第 {current} 步，共 {total} 步'**
  String onboardingStepProgress(int current, int total);

  /// No description provided for @onboardingSkipAction.
  ///
  /// In zh, this message translates to:
  /// **'跳过'**
  String get onboardingSkipAction;

  /// No description provided for @onboardingLaterAction.
  ///
  /// In zh, this message translates to:
  /// **'稍后配置'**
  String get onboardingLaterAction;

  /// No description provided for @onboardingPrevAction.
  ///
  /// In zh, this message translates to:
  /// **'上一步'**
  String get onboardingPrevAction;

  /// No description provided for @onboardingNextAction.
  ///
  /// In zh, this message translates to:
  /// **'下一步'**
  String get onboardingNextAction;

  /// No description provided for @onboardingStep1Title.
  ///
  /// In zh, this message translates to:
  /// **'欢迎使用 Yggdrasill'**
  String get onboardingStep1Title;

  /// No description provided for @onboardingStep1Lead.
  ///
  /// In zh, this message translates to:
  /// **'在一个工作台内完成写作、扮演与世界书整理。'**
  String get onboardingStep1Lead;

  /// No description provided for @onboardingFeatureNovelTitle.
  ///
  /// In zh, this message translates to:
  /// **'写作'**
  String get onboardingFeatureNovelTitle;

  /// No description provided for @onboardingFeatureNovelDesc.
  ///
  /// In zh, this message translates to:
  /// **'按章节与故事线推进正文，随时执行防吃书检查。'**
  String get onboardingFeatureNovelDesc;

  /// No description provided for @onboardingFeaturePlayTitle.
  ///
  /// In zh, this message translates to:
  /// **'扮演'**
  String get onboardingFeaturePlayTitle;

  /// No description provided for @onboardingFeaturePlayDesc.
  ///
  /// In zh, this message translates to:
  /// **'围绕世界设定自由互动，同步记录角色与事件变化。'**
  String get onboardingFeaturePlayDesc;

  /// No description provided for @onboardingFeatureWorldTitle.
  ///
  /// In zh, this message translates to:
  /// **'世界书'**
  String get onboardingFeatureWorldTitle;

  /// No description provided for @onboardingFeatureWorldDesc.
  ///
  /// In zh, this message translates to:
  /// **'用角色档案、事件树与关系图梳理完整世界设定。'**
  String get onboardingFeatureWorldDesc;

  /// No description provided for @onboardingStep2Title.
  ///
  /// In zh, this message translates to:
  /// **'配置模型'**
  String get onboardingStep2Title;

  /// No description provided for @onboardingStep2Lead.
  ///
  /// In zh, this message translates to:
  /// **'选择常用服务商并填写密钥，也可跳过稍后再在设置中配置。'**
  String get onboardingStep2Lead;

  /// No description provided for @onboardingStep3Title.
  ///
  /// In zh, this message translates to:
  /// **'开始创作'**
  String get onboardingStep3Title;

  /// No description provided for @onboardingStep3Body.
  ///
  /// In zh, this message translates to:
  /// **'现在可以打开内置示例作品熟悉界面，或直接进入工作台开始创作。'**
  String get onboardingStep3Body;

  /// No description provided for @onboardingModelReadyNotice.
  ///
  /// In zh, this message translates to:
  /// **'当前主力模型已就绪：{model}。'**
  String onboardingModelReadyNotice(String model);

  /// No description provided for @onboardingModelPendingNotice.
  ///
  /// In zh, this message translates to:
  /// **'尚未配置主力模型，之后可随时在设置中填写。'**
  String get onboardingModelPendingNotice;

  /// No description provided for @onboardingOpenSampleAction.
  ///
  /// In zh, this message translates to:
  /// **'打开示例作品'**
  String get onboardingOpenSampleAction;

  /// No description provided for @onboardingEnterWorkbenchAction.
  ///
  /// In zh, this message translates to:
  /// **'进入工作台'**
  String get onboardingEnterWorkbenchAction;

  /// No description provided for @ideTerminalCloseActive.
  ///
  /// In zh, this message translates to:
  /// **'关闭当前终端'**
  String get ideTerminalCloseActive;

  /// No description provided for @playOpeningDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'调整开局'**
  String get playOpeningDialogTitle;

  /// No description provided for @playOpeningPlanSection.
  ///
  /// In zh, this message translates to:
  /// **'开局方案'**
  String get playOpeningPlanSection;

  /// No description provided for @playOpeningModeRoleplay.
  ///
  /// In zh, this message translates to:
  /// **'扮演角色'**
  String get playOpeningModeRoleplay;

  /// No description provided for @playOpeningModeCustom.
  ///
  /// In zh, this message translates to:
  /// **'新建角色'**
  String get playOpeningModeCustom;

  /// No description provided for @playOpeningRoleSearchHint.
  ///
  /// In zh, this message translates to:
  /// **'搜索角色'**
  String get playOpeningRoleSearchHint;

  /// No description provided for @playOpeningRoleEmpty.
  ///
  /// In zh, this message translates to:
  /// **'当前作品暂无可扮演角色，可切换新建角色。'**
  String get playOpeningRoleEmpty;

  /// No description provided for @playOpeningCustomNameLabel.
  ///
  /// In zh, this message translates to:
  /// **'角色姓名'**
  String get playOpeningCustomNameLabel;

  /// No description provided for @playOpeningCustomNameHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：林渊'**
  String get playOpeningCustomNameHint;

  /// No description provided for @playOpeningCustomBioLabel.
  ///
  /// In zh, this message translates to:
  /// **'身份简介（可选）'**
  String get playOpeningCustomBioLabel;

  /// No description provided for @playOpeningCustomBioHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：游学四方的寒门士子'**
  String get playOpeningCustomBioHint;

  /// No description provided for @playOpeningCustomAppearanceLabel.
  ///
  /// In zh, this message translates to:
  /// **'外貌特征（可选）'**
  String get playOpeningCustomAppearanceLabel;

  /// No description provided for @playOpeningCustomAppearanceHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：青衫束发，目光沉静'**
  String get playOpeningCustomAppearanceHint;

  /// No description provided for @playOpeningSaveNameLabel.
  ///
  /// In zh, this message translates to:
  /// **'存档名称（可选）'**
  String get playOpeningSaveNameLabel;

  /// No description provided for @playOpeningSaveNameHint.
  ///
  /// In zh, this message translates to:
  /// **'留空按角色名自动命名'**
  String get playOpeningSaveNameHint;

  /// No description provided for @playOpeningPreviewSection.
  ///
  /// In zh, this message translates to:
  /// **'开局预览'**
  String get playOpeningPreviewSection;

  /// No description provided for @playOpeningSubmitAction.
  ///
  /// In zh, this message translates to:
  /// **'创建存档'**
  String get playOpeningSubmitAction;

  /// No description provided for @playOpeningAdjustSubmitAction.
  ///
  /// In zh, this message translates to:
  /// **'确认开局'**
  String get playOpeningAdjustSubmitAction;

  /// No description provided for @playOpeningRoleRequired.
  ///
  /// In zh, this message translates to:
  /// **'请选择一位扮演角色'**
  String get playOpeningRoleRequired;

  /// No description provided for @playOpeningActionTooltip.
  ///
  /// In zh, this message translates to:
  /// **'调整开局'**
  String get playOpeningActionTooltip;

  /// No description provided for @playIdentitySection.
  ///
  /// In zh, this message translates to:
  /// **'当前身份'**
  String get playIdentitySection;

  /// No description provided for @playIdentityRoleplayTag.
  ///
  /// In zh, this message translates to:
  /// **'扮演：{name}'**
  String playIdentityRoleplayTag(String name);

  /// No description provided for @playIdentityCustomTag.
  ///
  /// In zh, this message translates to:
  /// **'自建：{name}'**
  String playIdentityCustomTag(String name);

  /// No description provided for @playIdentityCustomUnnamed.
  ///
  /// In zh, this message translates to:
  /// **'自建角色'**
  String get playIdentityCustomUnnamed;

  /// No description provided for @playOpeningPromptTitle.
  ///
  /// In zh, this message translates to:
  /// **'尚未选定扮演身份'**
  String get playOpeningPromptTitle;

  /// No description provided for @playOpeningPromptBody.
  ///
  /// In zh, this message translates to:
  /// **'选择世界书角色扮演，或自建角色开局。'**
  String get playOpeningPromptBody;

  /// No description provided for @playOpeningPromptAction.
  ///
  /// In zh, this message translates to:
  /// **'选择身份'**
  String get playOpeningPromptAction;

  /// No description provided for @webdavTitle.
  ///
  /// In zh, this message translates to:
  /// **'云端同步'**
  String get webdavTitle;

  /// No description provided for @webdavEndpoint.
  ///
  /// In zh, this message translates to:
  /// **'WebDAV 地址'**
  String get webdavEndpoint;

  /// No description provided for @webdavEndpointDesc.
  ///
  /// In zh, this message translates to:
  /// **'同步内容会自动存放在该地址下的 Yggdrasill 文件夹中。'**
  String get webdavEndpointDesc;

  /// No description provided for @webdavUsername.
  ///
  /// In zh, this message translates to:
  /// **'用户名'**
  String get webdavUsername;

  /// No description provided for @webdavPassword.
  ///
  /// In zh, this message translates to:
  /// **'密码'**
  String get webdavPassword;

  /// No description provided for @webdavPassphrase.
  ///
  /// In zh, this message translates to:
  /// **'同步口令'**
  String get webdavPassphrase;

  /// No description provided for @webdavShowSecret.
  ///
  /// In zh, this message translates to:
  /// **'显示输入内容'**
  String get webdavShowSecret;

  /// No description provided for @webdavHideSecret.
  ///
  /// In zh, this message translates to:
  /// **'隐藏输入内容'**
  String get webdavHideSecret;

  /// No description provided for @webdavStartup.
  ///
  /// In zh, this message translates to:
  /// **'启动时自动同步'**
  String get webdavStartup;

  /// No description provided for @webdavEncryptWorks.
  ///
  /// In zh, this message translates to:
  /// **'加密作品内容'**
  String get webdavEncryptWorks;

  /// No description provided for @webdavEncryptDesc.
  ///
  /// In zh, this message translates to:
  /// **'设置和密钥始终加密。开启后，作品正文、世界书和存档也会加密。'**
  String get webdavEncryptDesc;

  /// No description provided for @webdavPassphraseDesc.
  ///
  /// In zh, this message translates to:
  /// **'在每台设备使用同一口令，才能读取加密内容。'**
  String get webdavPassphraseDesc;

  /// No description provided for @webdavTest.
  ///
  /// In zh, this message translates to:
  /// **'测试连接'**
  String get webdavTest;

  /// No description provided for @webdavConnected.
  ///
  /// In zh, this message translates to:
  /// **'连接成功'**
  String get webdavConnected;

  /// No description provided for @webdavSyncNow.
  ///
  /// In zh, this message translates to:
  /// **'立即同步'**
  String get webdavSyncNow;

  /// No description provided for @webdavRunning.
  ///
  /// In zh, this message translates to:
  /// **'正在同步…'**
  String get webdavRunning;

  /// No description provided for @webdavBackups.
  ///
  /// In zh, this message translates to:
  /// **'云端备份'**
  String get webdavBackups;

  /// No description provided for @webdavBackupAction.
  ///
  /// In zh, this message translates to:
  /// **'备份到云端'**
  String get webdavBackupAction;

  /// No description provided for @webdavConvertAction.
  ///
  /// In zh, this message translates to:
  /// **'转为同步作品'**
  String get webdavConvertAction;

  /// No description provided for @webdavBackupsEmpty.
  ///
  /// In zh, this message translates to:
  /// **'还没有云端备份'**
  String get webdavBackupsEmpty;

  /// No description provided for @webdavBackupsDesc.
  ///
  /// In zh, this message translates to:
  /// **'备份为 ZIP 文件。恢复时会创建一部新作品。'**
  String get webdavBackupsDesc;

  /// No description provided for @webdavBackupConfirmDesc.
  ///
  /// In zh, this message translates to:
  /// **'云端将保存一份可直接打开的 ZIP 文件，其中包含作品文件和存档。'**
  String get webdavBackupConfirmDesc;

  /// No description provided for @webdavRestoreAction.
  ///
  /// In zh, this message translates to:
  /// **'恢复'**
  String get webdavRestoreAction;

  /// No description provided for @webdavLoadingBackups.
  ///
  /// In zh, this message translates to:
  /// **'正在读取云端备份…'**
  String get webdavLoadingBackups;

  /// No description provided for @webdavRestoring.
  ///
  /// In zh, this message translates to:
  /// **'正在恢复…'**
  String get webdavRestoring;

  /// No description provided for @webdavNotSynced.
  ///
  /// In zh, this message translates to:
  /// **'尚未同步'**
  String get webdavNotSynced;

  /// No description provided for @webdavConflictDetails.
  ///
  /// In zh, this message translates to:
  /// **'冲突明细'**
  String get webdavConflictDetails;

  /// No description provided for @webdavConfigReadFailed.
  ///
  /// In zh, this message translates to:
  /// **'无法读取云端同步设置'**
  String get webdavConfigReadFailed;

  /// No description provided for @webdavConfigSaveFailed.
  ///
  /// In zh, this message translates to:
  /// **'无法保存云端同步设置'**
  String get webdavConfigSaveFailed;

  /// No description provided for @webdavNeedEndpoint.
  ///
  /// In zh, this message translates to:
  /// **'请先填写 WebDAV 地址'**
  String get webdavNeedEndpoint;

  /// No description provided for @webdavBadEndpoint.
  ///
  /// In zh, this message translates to:
  /// **'请输入有效的 WebDAV 地址'**
  String get webdavBadEndpoint;

  /// No description provided for @webdavNeedPassphrase.
  ///
  /// In zh, this message translates to:
  /// **'请先填写同步口令'**
  String get webdavNeedPassphrase;

  /// No description provided for @webdavAuthenticationFailed.
  ///
  /// In zh, this message translates to:
  /// **'同步口令不匹配，或云端加密文件已损坏。'**
  String get webdavAuthenticationFailed;

  /// No description provided for @webdavNetworkFailed.
  ///
  /// In zh, this message translates to:
  /// **'无法连接 WebDAV，请检查地址和网络。'**
  String get webdavNetworkFailed;

  /// No description provided for @webdavRemoteBusy.
  ///
  /// In zh, this message translates to:
  /// **'云端正在同步，请稍后重试。'**
  String get webdavRemoteBusy;

  /// No description provided for @webdavLocalBusy.
  ///
  /// In zh, this message translates to:
  /// **'设备正在同步'**
  String get webdavLocalBusy;

  /// No description provided for @webdavLocalChanged.
  ///
  /// In zh, this message translates to:
  /// **'设备上的内容已更新，请重新同步。'**
  String get webdavLocalChanged;

  /// No description provided for @webdavInvalidData.
  ///
  /// In zh, this message translates to:
  /// **'云端文件无法校验，请检查备份或同步文件。'**
  String get webdavInvalidData;

  /// No description provided for @webdavOperationFailed.
  ///
  /// In zh, this message translates to:
  /// **'操作未完成，请重试'**
  String get webdavOperationFailed;

  /// No description provided for @webdavMergedConflict.
  ///
  /// In zh, this message translates to:
  /// **'已合并冲突项'**
  String get webdavMergedConflict;

  /// No description provided for @webdavObjects.
  ///
  /// In zh, this message translates to:
  /// **'已同步 {works} 部作品。上传 {uploaded} 项，下载 {downloaded} 项，删除 {deleted} 项。'**
  String webdavObjects(int works, int uploaded, int downloaded, int deleted);

  /// No description provided for @webdavConflictCount.
  ///
  /// In zh, this message translates to:
  /// **'发现 {count} 项冲突'**
  String webdavConflictCount(int count);

  /// No description provided for @webdavLastRun.
  ///
  /// In zh, this message translates to:
  /// **'最近同步 {time}'**
  String webdavLastRun(String time);

  /// No description provided for @webdavHttpError.
  ///
  /// In zh, this message translates to:
  /// **'WebDAV 返回状态码 {code}'**
  String webdavHttpError(String code);

  /// No description provided for @webdavBackupCreated.
  ///
  /// In zh, this message translates to:
  /// **'已备份「{name}」'**
  String webdavBackupCreated(String name);

  /// No description provided for @webdavRestored.
  ///
  /// In zh, this message translates to:
  /// **'已恢复为「{title}」'**
  String webdavRestored(String title);

  /// No description provided for @webdavConverted.
  ///
  /// In zh, this message translates to:
  /// **'已转为同步作品「{title}」'**
  String webdavConverted(String title);

  /// No description provided for @webdavBackupSize.
  ///
  /// In zh, this message translates to:
  /// **'{size} KB'**
  String webdavBackupSize(String size);

  /// No description provided for @webdavForceUnlockAction.
  ///
  /// In zh, this message translates to:
  /// **'解除云端锁'**
  String get webdavForceUnlockAction;

  /// No description provided for @webdavForceUnlockConfirmTitle.
  ///
  /// In zh, this message translates to:
  /// **'确认解除云端锁'**
  String get webdavForceUnlockConfirmTitle;

  /// No description provided for @webdavForceUnlockConfirmBody.
  ///
  /// In zh, this message translates to:
  /// **'请先确认没有其他设备正在同步，再解除旧锁并继续同步。'**
  String get webdavForceUnlockConfirmBody;

  /// No description provided for @webdavCancelAction.
  ///
  /// In zh, this message translates to:
  /// **'取消同步'**
  String get webdavCancelAction;

  /// No description provided for @webdavCancelling.
  ///
  /// In zh, this message translates to:
  /// **'正在取消…'**
  String get webdavCancelling;

  /// No description provided for @webdavCancelled.
  ///
  /// In zh, this message translates to:
  /// **'已取消同步'**
  String get webdavCancelled;

  /// No description provided for @webdavStageConnecting.
  ///
  /// In zh, this message translates to:
  /// **'正在连接云端…'**
  String get webdavStageConnecting;

  /// No description provided for @webdavStageSettings.
  ///
  /// In zh, this message translates to:
  /// **'正在同步设置…'**
  String get webdavStageSettings;

  /// No description provided for @webdavStageAgent.
  ///
  /// In zh, this message translates to:
  /// **'正在同步 Agent 扩展…'**
  String get webdavStageAgent;

  /// No description provided for @webdavStageNorms.
  ///
  /// In zh, this message translates to:
  /// **'正在同步创作规范…'**
  String get webdavStageNorms;

  /// No description provided for @webdavStageWork.
  ///
  /// In zh, this message translates to:
  /// **'正在同步「{title}」'**
  String webdavStageWork(String title);

  /// No description provided for @webdavStageWorkCount.
  ///
  /// In zh, this message translates to:
  /// **'正在同步「{title}」（{done}/{total}）'**
  String webdavStageWorkCount(String title, int done, int total);

  /// No description provided for @webdavStageWorksParallel.
  ///
  /// In zh, this message translates to:
  /// **'正在并行同步「{title}」等 {active} 部作品（{done}/{total}）'**
  String webdavStageWorksParallel(
    String title,
    int active,
    int done,
    int total,
  );

  /// No description provided for @ideUnsavedConfirmTitle.
  ///
  /// In zh, this message translates to:
  /// **'保存修改'**
  String get ideUnsavedConfirmTitle;

  /// No description provided for @ideUnsavedConfirmBody.
  ///
  /// In zh, this message translates to:
  /// **'当前有未保存的修改（{files}），关闭前是否先保存？'**
  String ideUnsavedConfirmBody(String files);

  /// No description provided for @ideUnsavedDiscardAction.
  ///
  /// In zh, this message translates to:
  /// **'不保存'**
  String get ideUnsavedDiscardAction;

  /// No description provided for @novelMultiSceneReadonlyNotice.
  ///
  /// In zh, this message translates to:
  /// **'本章包含多个子场文件，此处仅支持只读浏览，请前往文件列表编辑各子场。'**
  String get novelMultiSceneReadonlyNotice;

  /// No description provided for @novelSyncWarningsTitle.
  ///
  /// In zh, this message translates to:
  /// **'同步提示（{count} 项）'**
  String novelSyncWarningsTitle(int count);

  /// No description provided for @novelSyncExtractFailedNotice.
  ///
  /// In zh, this message translates to:
  /// **'模型返回的内容格式不完整，已重试仍无法整理同步提案，请稍后重试。'**
  String get novelSyncExtractFailedNotice;

  /// No description provided for @novelSyncTruncatedNotice.
  ///
  /// In zh, this message translates to:
  /// **'模型输出达到长度上限被截断，未能完成同步提案整理，请在设置中留空或调大最大输出长度后重试。'**
  String get novelSyncTruncatedNotice;

  /// No description provided for @novelCheckDeepFailedNotice.
  ///
  /// In zh, this message translates to:
  /// **'模型返回的校对结果格式异常，已重试仍无法解析，请稍后重试。'**
  String get novelCheckDeepFailedNotice;

  /// No description provided for @novelCheckDeepTruncatedNotice.
  ///
  /// In zh, this message translates to:
  /// **'模型输出达到长度上限被截断，校对结果未返回完整，请在设置中留空或调大最大输出长度后重试。'**
  String get novelCheckDeepTruncatedNotice;

  /// No description provided for @novelSaveStatusFailed.
  ///
  /// In zh, this message translates to:
  /// **'保存失败'**
  String get novelSaveStatusFailed;

  /// No description provided for @novelSaveFailedSwitchBlocked.
  ///
  /// In zh, this message translates to:
  /// **'当前章节保存失败，请先重试保存后再切换章节。'**
  String get novelSaveFailedSwitchBlocked;

  /// No description provided for @playBusySwitchSaveBlocked.
  ///
  /// In zh, this message translates to:
  /// **'本轮内容仍在生成，请等待完成或停止后再切换存档。'**
  String get playBusySwitchSaveBlocked;

  /// No description provided for @settingsAllowEditBuiltinSkills.
  ///
  /// In zh, this message translates to:
  /// **'允许编辑内置技能'**
  String get settingsAllowEditBuiltinSkills;

  /// No description provided for @settingsAllowEditBuiltinSkillsDesc.
  ///
  /// In zh, this message translates to:
  /// **'日常规则建议使用 AGENTS.md 或自定义技能。开启后可编辑内置技能，关闭时立即恢复默认内容。'**
  String get settingsAllowEditBuiltinSkillsDesc;

  /// No description provided for @agentExtTabSkills.
  ///
  /// In zh, this message translates to:
  /// **'技能'**
  String get agentExtTabSkills;

  /// No description provided for @agentExtTabInstructions.
  ///
  /// In zh, this message translates to:
  /// **'指令'**
  String get agentExtTabInstructions;

  /// No description provided for @agentExtImportAction.
  ///
  /// In zh, this message translates to:
  /// **'导入'**
  String get agentExtImportAction;

  /// No description provided for @agentExtNewSkillAction.
  ///
  /// In zh, this message translates to:
  /// **'新建'**
  String get agentExtNewSkillAction;

  /// No description provided for @agentExtImportFolderAction.
  ///
  /// In zh, this message translates to:
  /// **'选择文件夹'**
  String get agentExtImportFolderAction;

  /// No description provided for @agentExtImportFileAction.
  ///
  /// In zh, this message translates to:
  /// **'选择文件'**
  String get agentExtImportFileAction;

  /// No description provided for @agentSkillCatCustomTitle.
  ///
  /// In zh, this message translates to:
  /// **'自定义技能'**
  String get agentSkillCatCustomTitle;

  /// No description provided for @agentSkillCatCustomDesc.
  ///
  /// In zh, this message translates to:
  /// **'由创作者在应用内新建或导入的自定义技能。'**
  String get agentSkillCatCustomDesc;

  /// No description provided for @agentExtCustomEmpty.
  ///
  /// In zh, this message translates to:
  /// **'尚未添加自定义技能，可点击新建或导入。'**
  String get agentExtCustomEmpty;

  /// No description provided for @agentExtOverriddenBadge.
  ///
  /// In zh, this message translates to:
  /// **'已修改'**
  String get agentExtOverriddenBadge;

  /// No description provided for @agentExtOfficialUpdatedBadge.
  ///
  /// In zh, this message translates to:
  /// **'官方已更新'**
  String get agentExtOfficialUpdatedBadge;

  /// No description provided for @agentExtReadonlyBadge.
  ///
  /// In zh, this message translates to:
  /// **'只读'**
  String get agentExtReadonlyBadge;

  /// No description provided for @agentExtOfficialViewBadge.
  ///
  /// In zh, this message translates to:
  /// **'官方版本'**
  String get agentExtOfficialViewBadge;

  /// No description provided for @agentExtViewOfficialAction.
  ///
  /// In zh, this message translates to:
  /// **'查看官方版本'**
  String get agentExtViewOfficialAction;

  /// No description provided for @agentExtBackToEditedAction.
  ///
  /// In zh, this message translates to:
  /// **'返回已修改版本'**
  String get agentExtBackToEditedAction;

  /// No description provided for @agentExtResetDefaultAction.
  ///
  /// In zh, this message translates to:
  /// **'恢复默认'**
  String get agentExtResetDefaultAction;

  /// No description provided for @agentExtResetConfirmTitle.
  ///
  /// In zh, this message translates to:
  /// **'恢复默认内容'**
  String get agentExtResetConfirmTitle;

  /// No description provided for @agentExtResetConfirmBody.
  ///
  /// In zh, this message translates to:
  /// **'将移除该内置技能的本地修改，并恢复为官方默认内容。'**
  String get agentExtResetConfirmBody;

  /// No description provided for @agentExtDeleteSkillAction.
  ///
  /// In zh, this message translates to:
  /// **'删除技能'**
  String get agentExtDeleteSkillAction;

  /// No description provided for @agentExtDeleteSkillConfirmTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除自定义技能'**
  String get agentExtDeleteSkillConfirmTitle;

  /// No description provided for @agentExtDeleteSkillConfirmBody.
  ///
  /// In zh, this message translates to:
  /// **'删除后将移除「{name}」及其全部参考文档，是否继续？'**
  String agentExtDeleteSkillConfirmBody(String name);

  /// No description provided for @agentExtAddRefAction.
  ///
  /// In zh, this message translates to:
  /// **'新增参考'**
  String get agentExtAddRefAction;

  /// No description provided for @agentExtDeleteRefAction.
  ///
  /// In zh, this message translates to:
  /// **'删除参考'**
  String get agentExtDeleteRefAction;

  /// No description provided for @agentExtRefPathLabel.
  ///
  /// In zh, this message translates to:
  /// **'参考路径'**
  String get agentExtRefPathLabel;

  /// No description provided for @agentExtRefPathHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：references/guide.md'**
  String get agentExtRefPathHint;

  /// No description provided for @agentExtNewSkillTitle.
  ///
  /// In zh, this message translates to:
  /// **'新建自定义技能'**
  String get agentExtNewSkillTitle;

  /// No description provided for @agentExtSkillIdLabel.
  ///
  /// In zh, this message translates to:
  /// **'技能 ID'**
  String get agentExtSkillIdLabel;

  /// No description provided for @agentExtSkillIdHint.
  ///
  /// In zh, this message translates to:
  /// **'小写字母、数字或连字符，不以 ygg- 开头'**
  String get agentExtSkillIdHint;

  /// No description provided for @agentExtSkillNameLabel.
  ///
  /// In zh, this message translates to:
  /// **'显示名称'**
  String get agentExtSkillNameLabel;

  /// No description provided for @agentExtSkillSummaryLabel.
  ///
  /// In zh, this message translates to:
  /// **'简短说明'**
  String get agentExtSkillSummaryLabel;

  /// No description provided for @agentExtOverwriteOption.
  ///
  /// In zh, this message translates to:
  /// **'同名时覆盖已有技能'**
  String get agentExtOverwriteOption;

  /// No description provided for @agentExtImportSummaryToast.
  ///
  /// In zh, this message translates to:
  /// **'已导入「{skillId}」（共 {files} 份文件，跳过 {skipped} 项）'**
  String agentExtImportSummaryToast(String skillId, int files, int skipped);

  /// No description provided for @agentExtSavedToast.
  ///
  /// In zh, this message translates to:
  /// **'已保存'**
  String get agentExtSavedToast;

  /// No description provided for @agentExtResetDoneToast.
  ///
  /// In zh, this message translates to:
  /// **'已恢复默认内容'**
  String get agentExtResetDoneToast;

  /// No description provided for @agentExtDeletedToast.
  ///
  /// In zh, this message translates to:
  /// **'已删除'**
  String get agentExtDeletedToast;

  /// No description provided for @agentExtReadonlyNotice.
  ///
  /// In zh, this message translates to:
  /// **'内置技能当前为只读，如需修改可在设置中开启「允许编辑内置技能」。'**
  String get agentExtReadonlyNotice;

  /// No description provided for @agentExtOfficialUpdatedNotice.
  ///
  /// In zh, this message translates to:
  /// **'内置官方版本已更新，可查看官方版本或恢复默认。'**
  String get agentExtOfficialUpdatedNotice;

  /// No description provided for @agentExtScopeGlobalTab.
  ///
  /// In zh, this message translates to:
  /// **'全局指令'**
  String get agentExtScopeGlobalTab;

  /// No description provided for @agentExtScopeProjectTab.
  ///
  /// In zh, this message translates to:
  /// **'作品指令'**
  String get agentExtScopeProjectTab;

  /// No description provided for @agentExtGlobalDesc.
  ///
  /// In zh, this message translates to:
  /// **'对全部作品生效，作为 AI 助手的长期补充指令。'**
  String get agentExtGlobalDesc;

  /// No description provided for @agentExtProjectDesc.
  ///
  /// In zh, this message translates to:
  /// **'仅对当前作品生效，存在冲突时优先于全局指令。'**
  String get agentExtProjectDesc;

  /// No description provided for @agentExtInstructionsHint.
  ///
  /// In zh, this message translates to:
  /// **'输入补充指令（Markdown 纯文本）…'**
  String get agentExtInstructionsHint;

  /// No description provided for @agentExtInstructionsSizeMeta.
  ///
  /// In zh, this message translates to:
  /// **'{used} KB（上限 {limit} KB）'**
  String agentExtInstructionsSizeMeta(String used, int limit);

  /// No description provided for @agentExtInstructionsTruncateWarn.
  ///
  /// In zh, this message translates to:
  /// **'当前内容超过 16 KB 上限，对话时超出部分会被截断。'**
  String get agentExtInstructionsTruncateWarn;

  /// No description provided for @agentExtNoProjectNotice.
  ///
  /// In zh, this message translates to:
  /// **'当前未打开作品，仅可编辑全局指令。'**
  String get agentExtNoProjectNotice;

  /// No description provided for @ideVisWorldMap.
  ///
  /// In zh, this message translates to:
  /// **'地图'**
  String get ideVisWorldMap;

  /// No description provided for @ideCmdOpenWorldMap.
  ///
  /// In zh, this message translates to:
  /// **'打开地图'**
  String get ideCmdOpenWorldMap;

  /// No description provided for @ideMapWorldRoot.
  ///
  /// In zh, this message translates to:
  /// **'世界'**
  String get ideMapWorldRoot;

  /// No description provided for @ideMapSpacePrefix.
  ///
  /// In zh, this message translates to:
  /// **'空间：'**
  String get ideMapSpacePrefix;

  /// No description provided for @ideMapFloorPrefix.
  ///
  /// In zh, this message translates to:
  /// **'高度：'**
  String get ideMapFloorPrefix;

  /// No description provided for @ideMapFloorAll.
  ///
  /// In zh, this message translates to:
  /// **'全部'**
  String get ideMapFloorAll;

  /// No description provided for @ideMapEditToggle.
  ///
  /// In zh, this message translates to:
  /// **'编辑位置'**
  String get ideMapEditToggle;

  /// No description provided for @ideMapMeasureToggle.
  ///
  /// In zh, this message translates to:
  /// **'测距'**
  String get ideMapMeasureToggle;

  /// No description provided for @ideMapEmpty.
  ///
  /// In zh, this message translates to:
  /// **'当前世界书暂无可展示的地点'**
  String get ideMapEmpty;

  /// No description provided for @ideMapAutoLayoutNotice.
  ///
  /// In zh, this message translates to:
  /// **'当前层含未定位地点，已按结构自动排布，可开启「编辑位置」拖拽保存坐标。'**
  String get ideMapAutoLayoutNotice;

  /// No description provided for @ideMapAutoLayoutBadge.
  ///
  /// In zh, this message translates to:
  /// **'自动排布'**
  String get ideMapAutoLayoutBadge;

  /// No description provided for @ideMapPositionedBadge.
  ///
  /// In zh, this message translates to:
  /// **'已定位'**
  String get ideMapPositionedBadge;

  /// No description provided for @ideMapIndependentBadge.
  ///
  /// In zh, this message translates to:
  /// **'独立空间'**
  String get ideMapIndependentBadge;

  /// No description provided for @ideMapMissingParentBadge.
  ///
  /// In zh, this message translates to:
  /// **'上级缺坐标'**
  String get ideMapMissingParentBadge;

  /// No description provided for @ideMapActiveNovelBadge.
  ///
  /// In zh, this message translates to:
  /// **'本章地点'**
  String get ideMapActiveNovelBadge;

  /// No description provided for @ideMapActivePlayBadge.
  ///
  /// In zh, this message translates to:
  /// **'当前所在'**
  String get ideMapActivePlayBadge;

  /// No description provided for @ideMapVisitedBadge.
  ///
  /// In zh, this message translates to:
  /// **'已探索'**
  String get ideMapVisitedBadge;

  /// No description provided for @ideMapNorthShort.
  ///
  /// In zh, this message translates to:
  /// **'北'**
  String get ideMapNorthShort;

  /// No description provided for @ideMapScaleUnitFallback.
  ///
  /// In zh, this message translates to:
  /// **'{value} 单位'**
  String ideMapScaleUnitFallback(String value);

  /// No description provided for @ideMapNodeStatsBadge.
  ///
  /// In zh, this message translates to:
  /// **'{chars} 人 · {events} 事件'**
  String ideMapNodeStatsBadge(int chars, int events);

  /// No description provided for @ideMapHasChildrenHint.
  ///
  /// In zh, this message translates to:
  /// **'含 {count} 处下级地点'**
  String ideMapHasChildrenHint(int count);

  /// No description provided for @ideMapExitToLabel.
  ///
  /// In zh, this message translates to:
  /// **'通往 {name}'**
  String ideMapExitToLabel(String name);

  /// No description provided for @ideMapCrossSpaceTag.
  ///
  /// In zh, this message translates to:
  /// **'跨空间'**
  String get ideMapCrossSpaceTag;

  /// No description provided for @ideMapEnterSublevel.
  ///
  /// In zh, this message translates to:
  /// **'进入下层'**
  String get ideMapEnterSublevel;

  /// No description provided for @ideMapBackToParent.
  ///
  /// In zh, this message translates to:
  /// **'返回上层'**
  String get ideMapBackToParent;

  /// No description provided for @ideMapSetNovelLocation.
  ///
  /// In zh, this message translates to:
  /// **'设为本章地点'**
  String get ideMapSetNovelLocation;

  /// No description provided for @ideMapSetNovelLocationNotice.
  ///
  /// In zh, this message translates to:
  /// **'请先在写作视图打开章节，再设置本章地点。'**
  String get ideMapSetNovelLocationNotice;

  /// No description provided for @ideMapSetNovelLocationToast.
  ///
  /// In zh, this message translates to:
  /// **'已将本章地点设为「{name}」'**
  String ideMapSetNovelLocationToast(String name);

  /// No description provided for @ideMapTravelHere.
  ///
  /// In zh, this message translates to:
  /// **'前往此地'**
  String get ideMapTravelHere;

  /// No description provided for @ideMapTravelCommand.
  ///
  /// In zh, this message translates to:
  /// **'前往 {name}'**
  String ideMapTravelCommand(String name);

  /// No description provided for @ideMapTravelPrefilledToast.
  ///
  /// In zh, this message translates to:
  /// **'已在扮演输入框填入「{command}」'**
  String ideMapTravelPrefilledToast(String command);

  /// No description provided for @ideMapSectionCoords.
  ///
  /// In zh, this message translates to:
  /// **'空间坐标'**
  String get ideMapSectionCoords;

  /// No description provided for @ideMapCoordOffset.
  ///
  /// In zh, this message translates to:
  /// **'相对偏移：{coord}'**
  String ideMapCoordOffset(String coord);

  /// No description provided for @ideMapCoordGlobal.
  ///
  /// In zh, this message translates to:
  /// **'全局坐标：{coord}'**
  String ideMapCoordGlobal(String coord);

  /// No description provided for @ideMapCoordUnset.
  ///
  /// In zh, this message translates to:
  /// **'尚未设置坐标'**
  String get ideMapCoordUnset;

  /// No description provided for @ideMapCoordAxisX.
  ///
  /// In zh, this message translates to:
  /// **'X（东正）'**
  String get ideMapCoordAxisX;

  /// No description provided for @ideMapCoordAxisY.
  ///
  /// In zh, this message translates to:
  /// **'Y（北正）'**
  String get ideMapCoordAxisY;

  /// No description provided for @ideMapCoordAxisZ.
  ///
  /// In zh, this message translates to:
  /// **'Z（高度）'**
  String get ideMapCoordAxisZ;

  /// No description provided for @ideMapCoordApplyBtn.
  ///
  /// In zh, this message translates to:
  /// **'应用坐标'**
  String get ideMapCoordApplyBtn;

  /// No description provided for @ideMapCoordInputHint.
  ///
  /// In zh, this message translates to:
  /// **'支持数值或已声明单位，如 2 丈'**
  String get ideMapCoordInputHint;

  /// No description provided for @ideMapCoordInputNumericHint.
  ///
  /// In zh, this message translates to:
  /// **'支持纯数字，提交时可初始化空间单位'**
  String get ideMapCoordInputNumericHint;

  /// No description provided for @ideMapCoordInvalidError.
  ///
  /// In zh, this message translates to:
  /// **'坐标格式无效，请输入有限数值或已声明单位。'**
  String get ideMapCoordInvalidError;

  /// No description provided for @ideMapSectionSlice.
  ///
  /// In zh, this message translates to:
  /// **'周边概览'**
  String get ideMapSectionSlice;

  /// No description provided for @ideMapSliceLoading.
  ///
  /// In zh, this message translates to:
  /// **'正在读取周边概览…'**
  String get ideMapSliceLoading;

  /// No description provided for @ideMapSliceEmpty.
  ///
  /// In zh, this message translates to:
  /// **'暂无周边地点信息'**
  String get ideMapSliceEmpty;

  /// No description provided for @ideMapSectionDirectChars.
  ///
  /// In zh, this message translates to:
  /// **'本地角色（{count}）'**
  String ideMapSectionDirectChars(int count);

  /// No description provided for @ideMapSectionSubChars.
  ///
  /// In zh, this message translates to:
  /// **'下级角色（{count}）'**
  String ideMapSectionSubChars(int count);

  /// No description provided for @ideMapSectionDirectEvents.
  ///
  /// In zh, this message translates to:
  /// **'本地事件（{count}）'**
  String ideMapSectionDirectEvents(int count);

  /// No description provided for @ideMapSectionSubEvents.
  ///
  /// In zh, this message translates to:
  /// **'下级事件（{count}）'**
  String ideMapSectionSubEvents(int count);

  /// No description provided for @ideMapFromChildTag.
  ///
  /// In zh, this message translates to:
  /// **'位于 {name}'**
  String ideMapFromChildTag(String name);

  /// No description provided for @ideMapSectionSubLocations.
  ///
  /// In zh, this message translates to:
  /// **'下级地点（{count}）'**
  String ideMapSectionSubLocations(int count);

  /// No description provided for @ideMapTimelineAll.
  ///
  /// In zh, this message translates to:
  /// **'全部'**
  String get ideMapTimelineAll;

  /// No description provided for @ideMapTimelineFilter.
  ///
  /// In zh, this message translates to:
  /// **'按时间'**
  String get ideMapTimelineFilter;

  /// No description provided for @ideMapTimelinePointLabel.
  ///
  /// In zh, this message translates to:
  /// **'{label} · {count} 事件'**
  String ideMapTimelinePointLabel(String label, int count);

  /// No description provided for @ideMapMeasurePromptStart.
  ///
  /// In zh, this message translates to:
  /// **'点击地图上任意地点作为测距起点。'**
  String get ideMapMeasurePromptStart;

  /// No description provided for @ideMapMeasurePromptEnd.
  ///
  /// In zh, this message translates to:
  /// **'起点已选「{name}」，再点击另一地点查看测距对比。'**
  String ideMapMeasurePromptEnd(String name);

  /// No description provided for @ideMapMeasureTitle.
  ///
  /// In zh, this message translates to:
  /// **'测距对比'**
  String get ideMapMeasureTitle;

  /// No description provided for @ideMapMeasureClear.
  ///
  /// In zh, this message translates to:
  /// **'清除测距'**
  String get ideMapMeasureClear;

  /// No description provided for @ideMapMeasureStraight.
  ///
  /// In zh, this message translates to:
  /// **'直线'**
  String get ideMapMeasureStraight;

  /// No description provided for @ideMapMeasureRoute.
  ///
  /// In zh, this message translates to:
  /// **'通道'**
  String get ideMapMeasureRoute;

  /// No description provided for @ideMapMeasureUnreachable.
  ///
  /// In zh, this message translates to:
  /// **'通道不可达'**
  String get ideMapMeasureUnreachable;

  /// No description provided for @ideMapMeasureCrossSpace.
  ///
  /// In zh, this message translates to:
  /// **'跨独立空间无法直算直线距离'**
  String get ideMapMeasureCrossSpace;

  /// No description provided for @ideMapMeasureVia.
  ///
  /// In zh, this message translates to:
  /// **'经由：{nodes}'**
  String ideMapMeasureVia(String nodes);

  /// No description provided for @ideMapMeasureDistancePair.
  ///
  /// In zh, this message translates to:
  /// **'路程 {physical} · 等效 {effective}'**
  String ideMapMeasureDistancePair(String physical, String effective);

  /// No description provided for @ideMapMeasureLoading.
  ///
  /// In zh, this message translates to:
  /// **'正在计算距离…'**
  String get ideMapMeasureLoading;

  /// No description provided for @ideMapDragOffsetPreview.
  ///
  /// In zh, this message translates to:
  /// **'偏移 {offset}'**
  String ideMapDragOffsetPreview(String offset);

  /// No description provided for @ideMapDragNearestPreview.
  ///
  /// In zh, this message translates to:
  /// **'距「{name}」{bearing} {distance}'**
  String ideMapDragNearestPreview(String name, String bearing, String distance);

  /// No description provided for @ideMapDragDurationApprox.
  ///
  /// In zh, this message translates to:
  /// **'{mode}约 {duration} {unit}'**
  String ideMapDragDurationApprox(String mode, String duration, String unit);

  /// No description provided for @ideMapDragDurationLessThan.
  ///
  /// In zh, this message translates to:
  /// **'{mode}不足 0.1 {unit}'**
  String ideMapDragDurationLessThan(String mode, String unit);

  /// No description provided for @ideMapSavedCoordToast.
  ///
  /// In zh, this message translates to:
  /// **'已更新「{name}」坐标'**
  String ideMapSavedCoordToast(String name);

  /// No description provided for @ideMapInitSpatialTitle.
  ///
  /// In zh, this message translates to:
  /// **'初始化空间设定'**
  String get ideMapInitSpatialTitle;

  /// No description provided for @ideMapInitSpatialBody.
  ///
  /// In zh, this message translates to:
  /// **'当前作品尚未创建空间单位设定，可选择预设生成「设定/空间.yaml」并保存本次坐标，或仅写入纯数字坐标。'**
  String get ideMapInitSpatialBody;

  /// No description provided for @ideMapPresetAncientTitle.
  ///
  /// In zh, this message translates to:
  /// **'古风尺度'**
  String get ideMapPresetAncientTitle;

  /// No description provided for @ideMapPresetAncientDesc.
  ///
  /// In zh, this message translates to:
  /// **'步、丈、里；步行、骑行、行军；官道、山路、水路。'**
  String get ideMapPresetAncientDesc;

  /// No description provided for @ideMapPresetModernTitle.
  ///
  /// In zh, this message translates to:
  /// **'现代尺度'**
  String get ideMapPresetModernTitle;

  /// No description provided for @ideMapPresetModernDesc.
  ///
  /// In zh, this message translates to:
  /// **'米、公里；步行、驾车、高铁；公路、山路、航线。'**
  String get ideMapPresetModernDesc;

  /// No description provided for @ideMapPresetScifiTitle.
  ///
  /// In zh, this message translates to:
  /// **'星际尺度'**
  String get ideMapPresetScifiTitle;

  /// No description provided for @ideMapPresetScifiDesc.
  ///
  /// In zh, this message translates to:
  /// **'天文单位、光年；亚光速、跃迁；航道、星云。'**
  String get ideMapPresetScifiDesc;

  /// No description provided for @ideMapInitSpatialConfirm.
  ///
  /// In zh, this message translates to:
  /// **'套用预设并保存'**
  String get ideMapInitSpatialConfirm;

  /// No description provided for @ideMapInitSpatialNumericOnly.
  ///
  /// In zh, this message translates to:
  /// **'仅保存纯数字坐标'**
  String get ideMapInitSpatialNumericOnly;

  /// No description provided for @ideMapInitSpatialSavedToast.
  ///
  /// In zh, this message translates to:
  /// **'已创建空间设定并保存「{name}」坐标'**
  String ideMapInitSpatialSavedToast(String name);

  /// No description provided for @ideMapPresentHereTag.
  ///
  /// In zh, this message translates to:
  /// **'在场'**
  String get ideMapPresentHereTag;

  /// No description provided for @ideMapDetailsCollapse.
  ///
  /// In zh, this message translates to:
  /// **'收起信息'**
  String get ideMapDetailsCollapse;

  /// No description provided for @ideMapDetailsExpand.
  ///
  /// In zh, this message translates to:
  /// **'展开信息'**
  String get ideMapDetailsExpand;

  /// No description provided for @ideMapBearingEast.
  ///
  /// In zh, this message translates to:
  /// **'正东'**
  String get ideMapBearingEast;

  /// No description provided for @ideMapBearingNortheast.
  ///
  /// In zh, this message translates to:
  /// **'东北'**
  String get ideMapBearingNortheast;

  /// No description provided for @ideMapBearingNorth.
  ///
  /// In zh, this message translates to:
  /// **'正北'**
  String get ideMapBearingNorth;

  /// No description provided for @ideMapBearingNorthwest.
  ///
  /// In zh, this message translates to:
  /// **'西北'**
  String get ideMapBearingNorthwest;

  /// No description provided for @ideMapBearingWest.
  ///
  /// In zh, this message translates to:
  /// **'正西'**
  String get ideMapBearingWest;

  /// No description provided for @ideMapBearingSouthwest.
  ///
  /// In zh, this message translates to:
  /// **'西南'**
  String get ideMapBearingSouthwest;

  /// No description provided for @ideMapBearingSouth.
  ///
  /// In zh, this message translates to:
  /// **'正南'**
  String get ideMapBearingSouth;

  /// No description provided for @ideMapBearingSoutheast.
  ///
  /// In zh, this message translates to:
  /// **'东南'**
  String get ideMapBearingSoutheast;

  /// No description provided for @ideMapBearingSame.
  ///
  /// In zh, this message translates to:
  /// **'同点'**
  String get ideMapBearingSame;

  /// No description provided for @ideExplorerSectionMaps.
  ///
  /// In zh, this message translates to:
  /// **'地图'**
  String get ideExplorerSectionMaps;

  /// No description provided for @ideExplorerBitmapMapNotice.
  ///
  /// In zh, this message translates to:
  /// **'请在地图视图查看或校准此底图'**
  String get ideExplorerBitmapMapNotice;

  /// No description provided for @agentToolNameMapTree.
  ///
  /// In zh, this message translates to:
  /// **'查看地图结构'**
  String get agentToolNameMapTree;

  /// No description provided for @agentToolNameMapDistance.
  ///
  /// In zh, this message translates to:
  /// **'计算地点距离'**
  String get agentToolNameMapDistance;

  /// No description provided for @agentToolNameMapSlice.
  ///
  /// In zh, this message translates to:
  /// **'查看周边地点'**
  String get agentToolNameMapSlice;

  /// No description provided for @agentToolNameMapCanvas.
  ///
  /// In zh, this message translates to:
  /// **'读取地图坐标'**
  String get agentToolNameMapCanvas;

  /// No description provided for @agentToolNameMapSaveBasemap.
  ///
  /// In zh, this message translates to:
  /// **'保存 SVG 底图'**
  String get agentToolNameMapSaveBasemap;

  /// No description provided for @ideMapBasemapTooltip.
  ///
  /// In zh, this message translates to:
  /// **'底图管理'**
  String get ideMapBasemapTooltip;

  /// No description provided for @ideMapBasemapImport.
  ///
  /// In zh, this message translates to:
  /// **'导入底图'**
  String get ideMapBasemapImport;

  /// No description provided for @ideMapBasemapChooseExisting.
  ///
  /// In zh, this message translates to:
  /// **'选用已有底图'**
  String get ideMapBasemapChooseExisting;

  /// No description provided for @ideMapBasemapCalibrate.
  ///
  /// In zh, this message translates to:
  /// **'校准底图'**
  String get ideMapBasemapCalibrate;

  /// No description provided for @ideMapBasemapShow.
  ///
  /// In zh, this message translates to:
  /// **'显示底图'**
  String get ideMapBasemapShow;

  /// No description provided for @ideMapBasemapHide.
  ///
  /// In zh, this message translates to:
  /// **'隐藏底图'**
  String get ideMapBasemapHide;

  /// No description provided for @ideMapBasemapOpacityLabel.
  ///
  /// In zh, this message translates to:
  /// **'底图透明度'**
  String get ideMapBasemapOpacityLabel;

  /// No description provided for @ideMapBasemapRemove.
  ///
  /// In zh, this message translates to:
  /// **'移除底图'**
  String get ideMapBasemapRemove;

  /// No description provided for @ideMapBasemapDrawWithAgent.
  ///
  /// In zh, this message translates to:
  /// **'用助手绘制底图'**
  String get ideMapBasemapDrawWithAgent;

  /// No description provided for @ideMapBasemapExistingEmpty.
  ///
  /// In zh, this message translates to:
  /// **'当前地图目录暂无可用底图'**
  String get ideMapBasemapExistingEmpty;

  /// No description provided for @ideMapBasemapImportTitle.
  ///
  /// In zh, this message translates to:
  /// **'选择底图文件'**
  String get ideMapBasemapImportTitle;

  /// No description provided for @ideMapBasemapImportedToast.
  ///
  /// In zh, this message translates to:
  /// **'已导入底图「{file}」'**
  String ideMapBasemapImportedToast(String file);

  /// No description provided for @ideMapBasemapSavedToast.
  ///
  /// In zh, this message translates to:
  /// **'已保存底图「{file}」'**
  String ideMapBasemapSavedToast(String file);

  /// No description provided for @ideMapBasemapRemovedToast.
  ///
  /// In zh, this message translates to:
  /// **'已解除当前层底图绑定'**
  String get ideMapBasemapRemovedToast;

  /// No description provided for @ideMapBasemapErrorMissing.
  ///
  /// In zh, this message translates to:
  /// **'当前层底图文件缺失「{file}」，请重新导入或移除绑定。'**
  String ideMapBasemapErrorMissing(String file);

  /// No description provided for @ideMapBasemapErrorInvalid.
  ///
  /// In zh, this message translates to:
  /// **'当前层底图「{file}」无法加载：{reason}'**
  String ideMapBasemapErrorInvalid(String file, String reason);

  /// No description provided for @ideMapBasemapSvgUnsafeReason.
  ///
  /// In zh, this message translates to:
  /// **'不符合静态 SVG 规范'**
  String get ideMapBasemapSvgUnsafeReason;

  /// No description provided for @ideMapBasemapDecodeFailedReason.
  ///
  /// In zh, this message translates to:
  /// **'图片解码失败'**
  String get ideMapBasemapDecodeFailedReason;

  /// No description provided for @ideMapBasemapDismissNotice.
  ///
  /// In zh, this message translates to:
  /// **'关闭提示'**
  String get ideMapBasemapDismissNotice;

  /// No description provided for @ideMapBasemapAgentPromptWorld.
  ///
  /// In zh, this message translates to:
  /// **'请为当前作品的世界根层绘制一张静态 SVG 地形底图。请先调用 ygg_map_canvas 获取物理范围、viewBox 与地点像素坐标，再调用 ygg_map_save_svg_basemap 保存并绑定底图。'**
  String get ideMapBasemapAgentPromptWorld;

  /// No description provided for @ideMapBasemapAgentPromptLayer.
  ///
  /// In zh, this message translates to:
  /// **'请为「{layer}」层绘制一张静态 SVG 底图。请先调用 ygg_map_canvas 查询父地点「{layerId}」的物理范围、viewBox 与子地点像素坐标，再调用 ygg_map_save_svg_basemap 保存并绑定底图。'**
  String ideMapBasemapAgentPromptLayer(String layer, String layerId);

  /// No description provided for @ideMapBasemapAgentPrefilledToast.
  ///
  /// In zh, this message translates to:
  /// **'已在 AI 助手填入绘图请求，可补充画风后发送'**
  String get ideMapBasemapAgentPrefilledToast;

  /// No description provided for @ideMapCalibTitle.
  ///
  /// In zh, this message translates to:
  /// **'底图校准'**
  String get ideMapCalibTitle;

  /// No description provided for @ideMapCalibModeTwoPoints.
  ///
  /// In zh, this message translates to:
  /// **'两点校准'**
  String get ideMapCalibModeTwoPoints;

  /// No description provided for @ideMapCalibModeRuler.
  ///
  /// In zh, this message translates to:
  /// **'标尺校准'**
  String get ideMapCalibModeRuler;

  /// No description provided for @ideMapCalibModeManual.
  ///
  /// In zh, this message translates to:
  /// **'手动范围'**
  String get ideMapCalibModeManual;

  /// No description provided for @ideMapCalibAnchorOne.
  ///
  /// In zh, this message translates to:
  /// **'锚点 1'**
  String get ideMapCalibAnchorOne;

  /// No description provided for @ideMapCalibAnchorTwo.
  ///
  /// In zh, this message translates to:
  /// **'锚点 2'**
  String get ideMapCalibAnchorTwo;

  /// No description provided for @ideMapCalibPointOne.
  ///
  /// In zh, this message translates to:
  /// **'起点'**
  String get ideMapCalibPointOne;

  /// No description provided for @ideMapCalibPointTwo.
  ///
  /// In zh, this message translates to:
  /// **'终点'**
  String get ideMapCalibPointTwo;

  /// No description provided for @ideMapCalibSelectLocation.
  ///
  /// In zh, this message translates to:
  /// **'绑定地点：'**
  String get ideMapCalibSelectLocation;

  /// No description provided for @ideMapCalibCustomCoord.
  ///
  /// In zh, this message translates to:
  /// **'手填坐标'**
  String get ideMapCalibCustomCoord;

  /// No description provided for @ideMapCalibTapImageHint.
  ///
  /// In zh, this message translates to:
  /// **'在预览底图上依次点击标定两个参考点。'**
  String get ideMapCalibTapImageHint;

  /// No description provided for @ideMapCalibRulerHint.
  ///
  /// In zh, this message translates to:
  /// **'在预览底图上点选两点，再填写已知物理距离。'**
  String get ideMapCalibRulerHint;

  /// No description provided for @ideMapCalibManualHint.
  ///
  /// In zh, this message translates to:
  /// **'填写当前层底图四边物理坐标，须满足西小于东、南小于北。'**
  String get ideMapCalibManualHint;

  /// No description provided for @ideMapCalibRulerDistanceLabel.
  ///
  /// In zh, this message translates to:
  /// **'已知距离'**
  String get ideMapCalibRulerDistanceLabel;

  /// No description provided for @ideMapCalibRulerDistanceHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：100 里'**
  String get ideMapCalibRulerDistanceHint;

  /// No description provided for @ideMapCalibCenterXLabel.
  ///
  /// In zh, this message translates to:
  /// **'图心 X'**
  String get ideMapCalibCenterXLabel;

  /// No description provided for @ideMapCalibCenterYLabel.
  ///
  /// In zh, this message translates to:
  /// **'图心 Y'**
  String get ideMapCalibCenterYLabel;

  /// No description provided for @ideMapCalibWestLabel.
  ///
  /// In zh, this message translates to:
  /// **'西边界'**
  String get ideMapCalibWestLabel;

  /// No description provided for @ideMapCalibSouthLabel.
  ///
  /// In zh, this message translates to:
  /// **'南边界'**
  String get ideMapCalibSouthLabel;

  /// No description provided for @ideMapCalibEastLabel.
  ///
  /// In zh, this message translates to:
  /// **'东边界'**
  String get ideMapCalibEastLabel;

  /// No description provided for @ideMapCalibNorthLabel.
  ///
  /// In zh, this message translates to:
  /// **'北边界'**
  String get ideMapCalibNorthLabel;

  /// No description provided for @ideMapCalibPreviewBounds.
  ///
  /// In zh, this message translates to:
  /// **'反算范围：{bounds}'**
  String ideMapCalibPreviewBounds(String bounds);

  /// No description provided for @ideMapCalibFitError.
  ///
  /// In zh, this message translates to:
  /// **'拟合误差：{error}'**
  String ideMapCalibFitError(String error);

  /// No description provided for @ideMapCalibPixelPos.
  ///
  /// In zh, this message translates to:
  /// **'像素：{x}, {y}'**
  String ideMapCalibPixelPos(String x, String y);

  /// No description provided for @ideMapCalibPickPointPrompt.
  ///
  /// In zh, this message translates to:
  /// **'点击底图选取'**
  String get ideMapCalibPickPointPrompt;

  /// No description provided for @ideMapCalibSaveAction.
  ///
  /// In zh, this message translates to:
  /// **'保存底图'**
  String get ideMapCalibSaveAction;

  /// No description provided for @ideMapCalibInvalidBounds.
  ///
  /// In zh, this message translates to:
  /// **'请填写有效范围，并保证西小于东、南小于北。'**
  String get ideMapCalibInvalidBounds;

  /// No description provided for @ideMapCalibNeedTwoPoints.
  ///
  /// In zh, this message translates to:
  /// **'请先在底图上标定两个参考点并填写对应坐标。'**
  String get ideMapCalibNeedTwoPoints;

  /// No description provided for @ideMapCalibNeedRuler.
  ///
  /// In zh, this message translates to:
  /// **'请先在底图上标定标尺两端并填写正数距离。'**
  String get ideMapCalibNeedRuler;

  /// No description provided for @ideMapCalibExistingTitle.
  ///
  /// In zh, this message translates to:
  /// **'选用已有底图'**
  String get ideMapCalibExistingTitle;

  /// No description provided for @ideMapCalibFileLabel.
  ///
  /// In zh, this message translates to:
  /// **'底图文件：{file}'**
  String ideMapCalibFileLabel(String file);

  /// No description provided for @ideExplorerSectionNorms.
  ///
  /// In zh, this message translates to:
  /// **'规范'**
  String get ideExplorerSectionNorms;

  /// No description provided for @normsManageTitle.
  ///
  /// In zh, this message translates to:
  /// **'预设管理'**
  String get normsManageTitle;

  /// No description provided for @normsManageAction.
  ///
  /// In zh, this message translates to:
  /// **'管理预设'**
  String get normsManageAction;

  /// No description provided for @normsCategoryText.
  ///
  /// In zh, this message translates to:
  /// **'文本规范'**
  String get normsCategoryText;

  /// No description provided for @normsCategoryStyle.
  ///
  /// In zh, this message translates to:
  /// **'文风'**
  String get normsCategoryStyle;

  /// No description provided for @normsCategoryNarrator.
  ///
  /// In zh, this message translates to:
  /// **'旁白'**
  String get normsCategoryNarrator;

  /// No description provided for @normsProjectDefaultsTitle.
  ///
  /// In zh, this message translates to:
  /// **'作品默认'**
  String get normsProjectDefaultsTitle;

  /// No description provided for @normsScopeBuiltin.
  ///
  /// In zh, this message translates to:
  /// **'内置'**
  String get normsScopeBuiltin;

  /// No description provided for @normsScopeGlobal.
  ///
  /// In zh, this message translates to:
  /// **'全局'**
  String get normsScopeGlobal;

  /// No description provided for @normsScopeProject.
  ///
  /// In zh, this message translates to:
  /// **'作品'**
  String get normsScopeProject;

  /// No description provided for @normsBindingFollow.
  ///
  /// In zh, this message translates to:
  /// **'跟随作品默认'**
  String get normsBindingFollow;

  /// No description provided for @normsBindingFollowWithCurrent.
  ///
  /// In zh, this message translates to:
  /// **'跟随作品默认（当前：{current}）'**
  String normsBindingFollowWithCurrent(String current);

  /// No description provided for @normsBindingOff.
  ///
  /// In zh, this message translates to:
  /// **'关闭'**
  String get normsBindingOff;

  /// No description provided for @normsBindingBuiltin.
  ///
  /// In zh, this message translates to:
  /// **'内置默认'**
  String get normsBindingBuiltin;

  /// No description provided for @normsBindingUnset.
  ///
  /// In zh, this message translates to:
  /// **'不限定'**
  String get normsBindingUnset;

  /// No description provided for @normsActionNew.
  ///
  /// In zh, this message translates to:
  /// **'新建'**
  String get normsActionNew;

  /// No description provided for @normsActionCopyBuiltin.
  ///
  /// In zh, this message translates to:
  /// **'复制底稿'**
  String get normsActionCopyBuiltin;

  /// No description provided for @normsActionEdit.
  ///
  /// In zh, this message translates to:
  /// **'编辑'**
  String get normsActionEdit;

  /// No description provided for @normsActionDelete.
  ///
  /// In zh, this message translates to:
  /// **'删除'**
  String get normsActionDelete;

  /// No description provided for @normsActionSave.
  ///
  /// In zh, this message translates to:
  /// **'保存'**
  String get normsActionSave;

  /// No description provided for @normsFieldName.
  ///
  /// In zh, this message translates to:
  /// **'预设名称'**
  String get normsFieldName;

  /// No description provided for @normsFieldNameHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：短句白描'**
  String get normsFieldNameHint;

  /// No description provided for @normsFieldScope.
  ///
  /// In zh, this message translates to:
  /// **'保存范围'**
  String get normsFieldScope;

  /// No description provided for @normsFieldTitle.
  ///
  /// In zh, this message translates to:
  /// **'标题'**
  String get normsFieldTitle;

  /// No description provided for @normsFieldSummary.
  ///
  /// In zh, this message translates to:
  /// **'简介'**
  String get normsFieldSummary;

  /// No description provided for @normsFieldPov.
  ///
  /// In zh, this message translates to:
  /// **'人称'**
  String get normsFieldPov;

  /// No description provided for @normsFieldLength.
  ///
  /// In zh, this message translates to:
  /// **'单轮篇幅'**
  String get normsFieldLength;

  /// No description provided for @normsFieldNarratorName.
  ///
  /// In zh, this message translates to:
  /// **'称呼'**
  String get normsFieldNarratorName;

  /// No description provided for @normsFieldNarratorRole.
  ///
  /// In zh, this message translates to:
  /// **'身份'**
  String get normsFieldNarratorRole;

  /// No description provided for @normsFieldNarratorTraits.
  ///
  /// In zh, this message translates to:
  /// **'性格立场'**
  String get normsFieldNarratorTraits;

  /// No description provided for @normsFieldNarratorVoice.
  ///
  /// In zh, this message translates to:
  /// **'口吻'**
  String get normsFieldNarratorVoice;

  /// No description provided for @normsFieldBody.
  ///
  /// In zh, this message translates to:
  /// **'正文'**
  String get normsFieldBody;

  /// No description provided for @normsFieldBodyHint.
  ///
  /// In zh, this message translates to:
  /// **'使用纯文本 Markdown 编写规则。'**
  String get normsFieldBodyHint;

  /// No description provided for @normsDeleteConfirmTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除预设'**
  String get normsDeleteConfirmTitle;

  /// No description provided for @normsDeleteConfirmBody.
  ///
  /// In zh, this message translates to:
  /// **'确定删除「{name}」？引用该预设的作品默认项会自动重置。'**
  String normsDeleteConfirmBody(String name);

  /// No description provided for @normsReadonlyHint.
  ///
  /// In zh, this message translates to:
  /// **'内置预设只读，可复制底稿后修改。'**
  String get normsReadonlyHint;

  /// No description provided for @normsNameRequired.
  ///
  /// In zh, this message translates to:
  /// **'请输入预设名称'**
  String get normsNameRequired;

  /// No description provided for @normsSavedNotice.
  ///
  /// In zh, this message translates to:
  /// **'预设已保存'**
  String get normsSavedNotice;

  /// No description provided for @normsDeletedNotice.
  ///
  /// In zh, this message translates to:
  /// **'预设已删除'**
  String get normsDeletedNotice;

  /// No description provided for @normsProjectDefaultSaved.
  ///
  /// In zh, this message translates to:
  /// **'作品默认已更新'**
  String get normsProjectDefaultSaved;

  /// No description provided for @normsProjectUnavailable.
  ///
  /// In zh, this message translates to:
  /// **'当前未打开作品，仅可管理全局预设。'**
  String get normsProjectUnavailable;

  /// No description provided for @normsMissingPresetBadge.
  ///
  /// In zh, this message translates to:
  /// **'未找到'**
  String get normsMissingPresetBadge;

  /// No description provided for @normsEmptyCategory.
  ///
  /// In zh, this message translates to:
  /// **'暂无预设'**
  String get normsEmptyCategory;

  /// No description provided for @playPrefsTooltip.
  ///
  /// In zh, this message translates to:
  /// **'偏好'**
  String get playPrefsTooltip;

  /// No description provided for @playPrefsSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'扮演偏好'**
  String get playPrefsSheetTitle;

  /// No description provided for @playPrefsSectionTextNorms.
  ///
  /// In zh, this message translates to:
  /// **'文本规范'**
  String get playPrefsSectionTextNorms;

  /// No description provided for @playPrefsCustomNormsLabel.
  ///
  /// In zh, this message translates to:
  /// **'补充要求'**
  String get playPrefsCustomNormsLabel;

  /// No description provided for @playPrefsCustomNormsHint.
  ///
  /// In zh, this message translates to:
  /// **'可选，追加到当前文本规范之后'**
  String get playPrefsCustomNormsHint;

  /// No description provided for @playPrefsSectionStyle.
  ///
  /// In zh, this message translates to:
  /// **'文风'**
  String get playPrefsSectionStyle;

  /// No description provided for @playPrefsStyleModeOff.
  ///
  /// In zh, this message translates to:
  /// **'不启用'**
  String get playPrefsStyleModeOff;

  /// No description provided for @playPrefsStyleCustomOnly.
  ///
  /// In zh, this message translates to:
  /// **'仅使用补充说明'**
  String get playPrefsStyleCustomOnly;

  /// No description provided for @playPrefsStylePresetLabel.
  ///
  /// In zh, this message translates to:
  /// **'文风预设'**
  String get playPrefsStylePresetLabel;

  /// No description provided for @playPrefsStyleCustomLabel.
  ///
  /// In zh, this message translates to:
  /// **'补充说明'**
  String get playPrefsStyleCustomLabel;

  /// No description provided for @playPrefsStylePovLabel.
  ///
  /// In zh, this message translates to:
  /// **'人称'**
  String get playPrefsStylePovLabel;

  /// No description provided for @playPrefsStylePovHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：第三人称'**
  String get playPrefsStylePovHint;

  /// No description provided for @playPrefsStyleLengthLabel.
  ///
  /// In zh, this message translates to:
  /// **'单轮篇幅'**
  String get playPrefsStyleLengthLabel;

  /// No description provided for @playPrefsStyleLengthHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：约 600 字'**
  String get playPrefsStyleLengthHint;

  /// No description provided for @playPrefsSectionNarrator.
  ///
  /// In zh, this message translates to:
  /// **'旁白角色'**
  String get playPrefsSectionNarrator;

  /// No description provided for @playPrefsNarratorEnable.
  ///
  /// In zh, this message translates to:
  /// **'启用旁白角色'**
  String get playPrefsNarratorEnable;

  /// No description provided for @playPrefsNarratorPresetLabel.
  ///
  /// In zh, this message translates to:
  /// **'旁白预设'**
  String get playPrefsNarratorPresetLabel;

  /// No description provided for @playPrefsNarratorNone.
  ///
  /// In zh, this message translates to:
  /// **'不选用预设'**
  String get playPrefsNarratorNone;

  /// No description provided for @playPrefsLivingTitle.
  ///
  /// In zh, this message translates to:
  /// **'允许动态新增设定'**
  String get playPrefsLivingTitle;

  /// No description provided for @playPrefsLivingDesc.
  ///
  /// In zh, this message translates to:
  /// **'开启后，后台状态更新可提出新人物、新地点或新装备供你确认。'**
  String get playPrefsLivingDesc;

  /// No description provided for @playPrefsTurnOptionsTitle.
  ///
  /// In zh, this message translates to:
  /// **'显示结尾行动选项'**
  String get playPrefsTurnOptionsTitle;

  /// No description provided for @playPrefsTurnOptionsDesc.
  ///
  /// In zh, this message translates to:
  /// **'开启后，将结尾编号参考拆分为可点选按钮，不会写入正文。'**
  String get playPrefsTurnOptionsDesc;

  /// No description provided for @playPrefsOpenGlobalSettings.
  ///
  /// In zh, this message translates to:
  /// **'全局设置'**
  String get playPrefsOpenGlobalSettings;

  /// No description provided for @playPrefsOpeningFoldTitle.
  ///
  /// In zh, this message translates to:
  /// **'扮演偏好'**
  String get playPrefsOpeningFoldTitle;

  /// No description provided for @playPrefsOpeningFoldHint.
  ///
  /// In zh, this message translates to:
  /// **'可选配置'**
  String get playPrefsOpeningFoldHint;

  /// No description provided for @playPrefsSaveFailed.
  ///
  /// In zh, this message translates to:
  /// **'保存偏好失败：{error}'**
  String playPrefsSaveFailed(String error);

  /// No description provided for @playTurnOptionsStripLabel.
  ///
  /// In zh, this message translates to:
  /// **'行动参考'**
  String get playTurnOptionsStripLabel;

  /// No description provided for @novelPrefsTooltip.
  ///
  /// In zh, this message translates to:
  /// **'写作偏好'**
  String get novelPrefsTooltip;

  /// No description provided for @novelPrefsSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'写作偏好'**
  String get novelPrefsSheetTitle;

  /// No description provided for @novelPrefsStorylineTitle.
  ///
  /// In zh, this message translates to:
  /// **'当前故事线（{title}）'**
  String novelPrefsStorylineTitle(String title);

  /// No description provided for @novelNormsTextLabel.
  ///
  /// In zh, this message translates to:
  /// **'文本规范'**
  String get novelNormsTextLabel;

  /// No description provided for @novelNormsStyleLabel.
  ///
  /// In zh, this message translates to:
  /// **'文风预设'**
  String get novelNormsStyleLabel;

  /// No description provided for @novelNormsEffectiveSummary.
  ///
  /// In zh, this message translates to:
  /// **'当前生效：{textNorms} · {style}'**
  String novelNormsEffectiveSummary(String textNorms, String style);

  /// No description provided for @novelNormsSaveFailed.
  ///
  /// In zh, this message translates to:
  /// **'更新规范失败：{error}'**
  String novelNormsSaveFailed(String error);

  /// No description provided for @normsImportStAction.
  ///
  /// In zh, this message translates to:
  /// **'导入酒馆预设'**
  String get normsImportStAction;

  /// No description provided for @stImportStepPick.
  ///
  /// In zh, this message translates to:
  /// **'挑选条目'**
  String get stImportStepPick;

  /// No description provided for @stImportStepConvert.
  ///
  /// In zh, this message translates to:
  /// **'转换保存'**
  String get stImportStepConvert;

  /// No description provided for @stImportPickFileBtn.
  ///
  /// In zh, this message translates to:
  /// **'选择 JSON 文件'**
  String get stImportPickFileBtn;

  /// No description provided for @stImportRepickFileBtn.
  ///
  /// In zh, this message translates to:
  /// **'重选文件'**
  String get stImportRepickFileBtn;

  /// No description provided for @stImportEmptyTitle.
  ///
  /// In zh, this message translates to:
  /// **'导入 SillyTavern 预设'**
  String get stImportEmptyTitle;

  /// No description provided for @stImportEmptyBody.
  ///
  /// In zh, this message translates to:
  /// **'支持导入 16 MB 以内的预设 JSON 文件，自动清理扩展脚本、转换宏变量并过滤无效占位项。'**
  String get stImportEmptyBody;

  /// No description provided for @stImportParsingNotice.
  ///
  /// In zh, this message translates to:
  /// **'正在解析预设…'**
  String get stImportParsingNotice;

  /// No description provided for @stImportFileLabel.
  ///
  /// In zh, this message translates to:
  /// **'已选文件：{name}'**
  String stImportFileLabel(String name);

  /// No description provided for @stImportSummaryLine.
  ///
  /// In zh, this message translates to:
  /// **'启用 {enabled} · 未启用 {disabled} · 已过滤 {filtered}'**
  String stImportSummaryLine(int enabled, int disabled, int filtered);

  /// No description provided for @stImportUnwrappedVarsBadge.
  ///
  /// In zh, this message translates to:
  /// **'解包 {count} 项变量'**
  String stImportUnwrappedVarsBadge(int count);

  /// No description provided for @stImportExtensionsStripped.
  ///
  /// In zh, this message translates to:
  /// **'已剥离扩展 {size}'**
  String stImportExtensionsStripped(String size);

  /// No description provided for @stImportExtensionsStrippedRegex.
  ///
  /// In zh, this message translates to:
  /// **'已剥离扩展 {size}（含 {count} 条正则）'**
  String stImportExtensionsStrippedRegex(String size, int count);

  /// No description provided for @stImportSamplingLabel.
  ///
  /// In zh, this message translates to:
  /// **'采样参考'**
  String get stImportSamplingLabel;

  /// No description provided for @stImportHintPlayRule.
  ///
  /// In zh, this message translates to:
  /// **'扮演规则'**
  String get stImportHintPlayRule;

  /// No description provided for @stImportHintShell.
  ///
  /// In zh, this message translates to:
  /// **'酒馆外壳'**
  String get stImportHintShell;

  /// No description provided for @stImportFlagMacros.
  ///
  /// In zh, this message translates to:
  /// **'宏'**
  String get stImportFlagMacros;

  /// No description provided for @stImportFlagEjs.
  ///
  /// In zh, this message translates to:
  /// **'EJS'**
  String get stImportFlagEjs;

  /// No description provided for @stImportFlagHtml.
  ///
  /// In zh, this message translates to:
  /// **'HTML'**
  String get stImportFlagHtml;

  /// No description provided for @stImportFlagCot.
  ///
  /// In zh, this message translates to:
  /// **'思维链'**
  String get stImportFlagCot;

  /// No description provided for @stImportFlagJailbreak.
  ///
  /// In zh, this message translates to:
  /// **'破甲'**
  String get stImportFlagJailbreak;

  /// No description provided for @stImportNoiseMarker.
  ///
  /// In zh, this message translates to:
  /// **'占位标记'**
  String get stImportNoiseMarker;

  /// No description provided for @stImportNoiseSeparator.
  ///
  /// In zh, this message translates to:
  /// **'空行分隔'**
  String get stImportNoiseSeparator;

  /// No description provided for @stImportNoiseVarReset.
  ///
  /// In zh, this message translates to:
  /// **'变量清零'**
  String get stImportNoiseVarReset;

  /// No description provided for @stImportNoiseRandom.
  ///
  /// In zh, this message translates to:
  /// **'随机噪声'**
  String get stImportNoiseRandom;

  /// No description provided for @stImportNoiseXml.
  ///
  /// In zh, this message translates to:
  /// **'纯标签壳'**
  String get stImportNoiseXml;

  /// No description provided for @stImportNoiseSlotWrapper.
  ///
  /// In zh, this message translates to:
  /// **'槽位壳'**
  String get stImportNoiseSlotWrapper;

  /// No description provided for @stImportNoisePrefillStub.
  ///
  /// In zh, this message translates to:
  /// **'回复桩'**
  String get stImportNoisePrefillStub;

  /// No description provided for @stImportShellSkippedNotice.
  ///
  /// In zh, this message translates to:
  /// **'已默认跳过 {count} 条酒馆外壳条目，可按需手动勾选。'**
  String stImportShellSkippedNotice(int count);

  /// No description provided for @stImportConflictTitle.
  ///
  /// In zh, this message translates to:
  /// **'互斥提示'**
  String get stImportConflictTitle;

  /// No description provided for @stImportConflictAgency.
  ///
  /// In zh, this message translates to:
  /// **'抢话规则冲突：{names}'**
  String stImportConflictAgency(String names);

  /// No description provided for @stImportConflictPov.
  ///
  /// In zh, this message translates to:
  /// **'人称冲突（{values}）：{names}'**
  String stImportConflictPov(String values, String names);

  /// No description provided for @stImportConflictLength.
  ///
  /// In zh, this message translates to:
  /// **'篇幅冲突（{values}）：{names}'**
  String stImportConflictLength(String values, String names);

  /// No description provided for @stImportConflictMultiStyle.
  ///
  /// In zh, this message translates to:
  /// **'单文件含多套文风：{names}'**
  String stImportConflictMultiStyle(String names);

  /// No description provided for @stImportOfflineSplitTab.
  ///
  /// In zh, this message translates to:
  /// **'按分类拆分'**
  String get stImportOfflineSplitTab;

  /// No description provided for @stImportOfflineSingleTab.
  ///
  /// In zh, this message translates to:
  /// **'合并单文件'**
  String get stImportOfflineSingleTab;

  /// No description provided for @stImportOfflineSplitEmptyNotice.
  ///
  /// In zh, this message translates to:
  /// **'当前选择未生成可用预设，请返回调整条目。'**
  String get stImportOfflineSplitEmptyNotice;

  /// No description provided for @stImportDisabledSection.
  ///
  /// In zh, this message translates to:
  /// **'未启用可选条目（{count}）'**
  String stImportDisabledSection(int count);

  /// No description provided for @stImportFilteredSection.
  ///
  /// In zh, this message translates to:
  /// **'已过滤噪声（{count}）'**
  String stImportFilteredSection(int count);

  /// No description provided for @stImportCharCount.
  ///
  /// In zh, this message translates to:
  /// **'{count} 字'**
  String stImportCharCount(int count);

  /// No description provided for @stImportSelectedCount.
  ///
  /// In zh, this message translates to:
  /// **'已选 {count} 条'**
  String stImportSelectedCount(int count);

  /// No description provided for @stImportNextBtn.
  ///
  /// In zh, this message translates to:
  /// **'下一步'**
  String get stImportNextBtn;

  /// No description provided for @stImportBackBtn.
  ///
  /// In zh, this message translates to:
  /// **'返回挑选'**
  String get stImportBackBtn;

  /// No description provided for @stImportModeAi.
  ///
  /// In zh, this message translates to:
  /// **'AI 整理'**
  String get stImportModeAi;

  /// No description provided for @stImportModeOffline.
  ///
  /// In zh, this message translates to:
  /// **'直接合并'**
  String get stImportModeOffline;

  /// No description provided for @stImportAiUnconfiguredBody.
  ///
  /// In zh, this message translates to:
  /// **'尚未配置主力模型，无法发起 AI 整理。可先前往设置配置模型，或改用直接合并。'**
  String get stImportAiUnconfiguredBody;

  /// No description provided for @stImportSwitchOfflineBtn.
  ///
  /// In zh, this message translates to:
  /// **'改用直接合并'**
  String get stImportSwitchOfflineBtn;

  /// No description provided for @stImportAiGoalLabel.
  ///
  /// In zh, this message translates to:
  /// **'整理偏好'**
  String get stImportAiGoalLabel;

  /// No description provided for @stImportAiGoalHint.
  ///
  /// In zh, this message translates to:
  /// **'可选，例如：保留去 AI 味规则，偏冷峻短句'**
  String get stImportAiGoalHint;

  /// No description provided for @stImportAiStartBtn.
  ///
  /// In zh, this message translates to:
  /// **'开始整理'**
  String get stImportAiStartBtn;

  /// No description provided for @stImportAiStopBtn.
  ///
  /// In zh, this message translates to:
  /// **'停止'**
  String get stImportAiStopBtn;

  /// No description provided for @stImportAiStreamingNotice.
  ///
  /// In zh, this message translates to:
  /// **'正在接收整理结果…'**
  String get stImportAiStreamingNotice;

  /// No description provided for @stImportAiFailedNotice.
  ///
  /// In zh, this message translates to:
  /// **'整理失败：{detail}'**
  String stImportAiFailedNotice(String detail);

  /// No description provided for @stImportAiEmptyModelReplyNotice.
  ///
  /// In zh, this message translates to:
  /// **'模型未返回可用内容，请重试。'**
  String get stImportAiEmptyModelReplyNotice;

  /// No description provided for @stImportDraftEnable.
  ///
  /// In zh, this message translates to:
  /// **'启用'**
  String get stImportDraftEnable;

  /// No description provided for @stImportDroppedNotesTitle.
  ///
  /// In zh, this message translates to:
  /// **'已剔除项'**
  String get stImportDroppedNotesTitle;

  /// No description provided for @stImportSetProjectDefault.
  ///
  /// In zh, this message translates to:
  /// **'设为当前作品默认'**
  String get stImportSetProjectDefault;

  /// No description provided for @stImportSaveDraftsBtn.
  ///
  /// In zh, this message translates to:
  /// **'保存选中预设'**
  String get stImportSaveDraftsBtn;

  /// No description provided for @stImportSaveOfflineBtn.
  ///
  /// In zh, this message translates to:
  /// **'保存预设'**
  String get stImportSaveOfflineBtn;

  /// No description provided for @stImportOfflineCategoryLabel.
  ///
  /// In zh, this message translates to:
  /// **'目标分类'**
  String get stImportOfflineCategoryLabel;

  /// No description provided for @stImportOfflinePreviewBtn.
  ///
  /// In zh, this message translates to:
  /// **'生成预览'**
  String get stImportOfflinePreviewBtn;

  /// No description provided for @stImportSavingNotice.
  ///
  /// In zh, this message translates to:
  /// **'正在保存…'**
  String get stImportSavingNotice;

  /// No description provided for @stImportNoDraftSelectedNotice.
  ///
  /// In zh, this message translates to:
  /// **'请至少启用一条预设草稿。'**
  String get stImportNoDraftSelectedNotice;

  /// No description provided for @stImportReadFileFailed.
  ///
  /// In zh, this message translates to:
  /// **'读取预设文件失败：{detail}'**
  String stImportReadFileFailed(String detail);

  /// No description provided for @stImportPickUnsupportedNotice.
  ///
  /// In zh, this message translates to:
  /// **'未获取到有效文件内容。'**
  String get stImportPickUnsupportedNotice;

  /// No description provided for @stImportNeedEntriesNotice.
  ///
  /// In zh, this message translates to:
  /// **'请先选择至少一条预设条目。'**
  String get stImportNeedEntriesNotice;

  /// No description provided for @stImportSaveErrorNotice.
  ///
  /// In zh, this message translates to:
  /// **'保存失败：{detail}'**
  String stImportSaveErrorNotice(String detail);

  /// No description provided for @stImportExpandPreview.
  ///
  /// In zh, this message translates to:
  /// **'展开预览'**
  String get stImportExpandPreview;

  /// No description provided for @stImportCollapsePreview.
  ///
  /// In zh, this message translates to:
  /// **'收起预览'**
  String get stImportCollapsePreview;

  /// No description provided for @stImportAiDefaultModelBadge.
  ///
  /// In zh, this message translates to:
  /// **'当前模型：{model}'**
  String stImportAiDefaultModelBadge(String model);

  /// No description provided for @stImportGlobalOnlyHint.
  ///
  /// In zh, this message translates to:
  /// **'当前未打开作品，保存范围已锁定为全局。'**
  String get stImportGlobalOnlyHint;

  /// No description provided for @settingsBackendApi.
  ///
  /// In zh, this message translates to:
  /// **'API 接口'**
  String get settingsBackendApi;

  /// No description provided for @settingsBackendCli.
  ///
  /// In zh, this message translates to:
  /// **'本机 CLI'**
  String get settingsBackendCli;

  /// No description provided for @settingsCliPrimaryLead.
  ///
  /// In zh, this message translates to:
  /// **'使用本机已登录的 CLI 工具；未开启独立后台模型时默认复用主力模型。'**
  String get settingsCliPrimaryLead;

  /// No description provided for @settingsCliPresetLabel.
  ///
  /// In zh, this message translates to:
  /// **'CLI 工具'**
  String get settingsCliPresetLabel;

  /// No description provided for @settingsCliPresetCustom.
  ///
  /// In zh, this message translates to:
  /// **'自定义命令'**
  String get settingsCliPresetCustom;

  /// No description provided for @settingsCliPresetDetected.
  ///
  /// In zh, this message translates to:
  /// **'已检测'**
  String get settingsCliPresetDetected;

  /// No description provided for @settingsCliPresetMissing.
  ///
  /// In zh, this message translates to:
  /// **'未安装'**
  String get settingsCliPresetMissing;

  /// No description provided for @settingsCliAdapterLabel.
  ///
  /// In zh, this message translates to:
  /// **'协议'**
  String get settingsCliAdapterLabel;

  /// No description provided for @settingsCliAdapterAcp.
  ///
  /// In zh, this message translates to:
  /// **'ACP'**
  String get settingsCliAdapterAcp;

  /// No description provided for @settingsCliAdapterCodex.
  ///
  /// In zh, this message translates to:
  /// **'Codex'**
  String get settingsCliAdapterCodex;

  /// No description provided for @settingsCliCommandLabel.
  ///
  /// In zh, this message translates to:
  /// **'可执行路径'**
  String get settingsCliCommandLabel;

  /// No description provided for @settingsCliCommandHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：/usr/local/bin/my-agent'**
  String get settingsCliCommandHint;

  /// No description provided for @settingsCliArgsLabel.
  ///
  /// In zh, this message translates to:
  /// **'启动参数'**
  String get settingsCliArgsLabel;

  /// No description provided for @settingsCliArgsHint.
  ///
  /// In zh, this message translates to:
  /// **'可选，多个参数用空格分隔'**
  String get settingsCliArgsHint;

  /// No description provided for @settingsCliModelHint.
  ///
  /// In zh, this message translates to:
  /// **'留空则跟随 CLI 默认'**
  String get settingsCliModelHint;

  /// No description provided for @settingsCliModelDefault.
  ///
  /// In zh, this message translates to:
  /// **'默认模型'**
  String get settingsCliModelDefault;

  /// No description provided for @settingsCliEmptyModelOption.
  ///
  /// In zh, this message translates to:
  /// **'跟随默认'**
  String get settingsCliEmptyModelOption;

  /// No description provided for @settingsCliRefreshModelsTooltip.
  ///
  /// In zh, this message translates to:
  /// **'刷新可用模型'**
  String get settingsCliRefreshModelsTooltip;

  /// No description provided for @settingsCliThoughtLabel.
  ///
  /// In zh, this message translates to:
  /// **'思考强度'**
  String get settingsCliThoughtLabel;

  /// No description provided for @settingsCliThoughtDefault.
  ///
  /// In zh, this message translates to:
  /// **'默认'**
  String get settingsCliThoughtDefault;

  /// No description provided for @settingsCliPermissionLabel.
  ///
  /// In zh, this message translates to:
  /// **'执行权限'**
  String get settingsCliPermissionLabel;

  /// No description provided for @settingsSectionCreative.
  ///
  /// In zh, this message translates to:
  /// **'创作偏好'**
  String get settingsSectionCreative;

  /// No description provided for @settingsCreativeInteractionTitle.
  ///
  /// In zh, this message translates to:
  /// **'扮演交互'**
  String get settingsCreativeInteractionTitle;

  /// No description provided for @settingsAutoApproveGrowthTitle.
  ///
  /// In zh, this message translates to:
  /// **'自动通过设定变更'**
  String get settingsAutoApproveGrowthTitle;

  /// No description provided for @settingsAutoApproveGrowthDesc.
  ///
  /// In zh, this message translates to:
  /// **'开启后，本轮新增的角色、地点、装备或事件变更会自动生效，仍可随时修改或丢弃。'**
  String get settingsAutoApproveGrowthDesc;

  /// No description provided for @settingsGlobalNormsTitle.
  ///
  /// In zh, this message translates to:
  /// **'全局默认规范'**
  String get settingsGlobalNormsTitle;

  /// No description provided for @settingsGlobalNormsLead.
  ///
  /// In zh, this message translates to:
  /// **'未单独设置规范的作品会继承这里的默认文本规范与文风。'**
  String get settingsGlobalNormsLead;

  /// No description provided for @settingsGlobalNormsSaveFailed.
  ///
  /// In zh, this message translates to:
  /// **'保存默认规范失败：{error}'**
  String settingsGlobalNormsSaveFailed(String error);

  /// No description provided for @settingsCliProxyLabel.
  ///
  /// In zh, this message translates to:
  /// **'代理模式'**
  String get settingsCliProxyLabel;

  /// No description provided for @settingsCliProxyFollow.
  ///
  /// In zh, this message translates to:
  /// **'跟随系统'**
  String get settingsCliProxyFollow;

  /// No description provided for @settingsCliProxyCustom.
  ///
  /// In zh, this message translates to:
  /// **'指定代理'**
  String get settingsCliProxyCustom;

  /// No description provided for @settingsCliProxyDirect.
  ///
  /// In zh, this message translates to:
  /// **'直连'**
  String get settingsCliProxyDirect;

  /// No description provided for @settingsCliProxyUrlLabel.
  ///
  /// In zh, this message translates to:
  /// **'代理地址'**
  String get settingsCliProxyUrlLabel;

  /// No description provided for @settingsCliProxyUrlHint.
  ///
  /// In zh, this message translates to:
  /// **'http://127.0.0.1:7890'**
  String get settingsCliProxyUrlHint;

  /// No description provided for @settingsCliTestPassed.
  ///
  /// In zh, this message translates to:
  /// **'连接成功（{ms} 毫秒，可用模型 {count} 个）'**
  String settingsCliTestPassed(int ms, int count);

  /// No description provided for @settingsCliTestFailed.
  ///
  /// In zh, this message translates to:
  /// **'连接失败：{detail}'**
  String settingsCliTestFailed(String detail);

  /// No description provided for @settingsSectionMcp.
  ///
  /// In zh, this message translates to:
  /// **'外部 MCP 服务'**
  String get settingsSectionMcp;

  /// No description provided for @settingsMcpLead.
  ///
  /// In zh, this message translates to:
  /// **'供外部客户端接入世界树工具，可按需开启只读模式。'**
  String get settingsMcpLead;

  /// No description provided for @settingsMcpReadOnly.
  ///
  /// In zh, this message translates to:
  /// **'只读模式'**
  String get settingsMcpReadOnly;

  /// No description provided for @settingsMcpReadOnlyDesc.
  ///
  /// In zh, this message translates to:
  /// **'开启后仅开放查询工具，隐藏所有写入操作。'**
  String get settingsMcpReadOnlyDesc;

  /// No description provided for @settingsMcpCopyBtn.
  ///
  /// In zh, this message translates to:
  /// **'复制 MCP 配置'**
  String get settingsMcpCopyBtn;

  /// No description provided for @settingsMcpCopiedToast.
  ///
  /// In zh, this message translates to:
  /// **'已复制 MCP 配置至剪贴板'**
  String get settingsMcpCopiedToast;

  /// No description provided for @settingsMcpSourceBundled.
  ///
  /// In zh, this message translates to:
  /// **'内置'**
  String get settingsMcpSourceBundled;

  /// No description provided for @settingsMcpSourceCli.
  ///
  /// In zh, this message translates to:
  /// **'ygg 命令'**
  String get settingsMcpSourceCli;

  /// No description provided for @settingsMcpLoadFailed.
  ///
  /// In zh, this message translates to:
  /// **'读取 MCP 配置失败：{detail}'**
  String settingsMcpLoadFailed(String detail);

  /// No description provided for @agentNewSessionTooltip.
  ///
  /// In zh, this message translates to:
  /// **'新建会话'**
  String get agentNewSessionTooltip;

  /// No description provided for @agentSessionsBtn.
  ///
  /// In zh, this message translates to:
  /// **'历史会话'**
  String get agentSessionsBtn;

  /// No description provided for @agentSessionsSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'历史会话'**
  String get agentSessionsSheetTitle;

  /// No description provided for @agentSessionsSearchHint.
  ///
  /// In zh, this message translates to:
  /// **'搜索标题或对话正文…'**
  String get agentSessionsSearchHint;

  /// No description provided for @agentSessionsFilterAll.
  ///
  /// In zh, this message translates to:
  /// **'全部'**
  String get agentSessionsFilterAll;

  /// No description provided for @agentSessionsFilterApi.
  ///
  /// In zh, this message translates to:
  /// **'API'**
  String get agentSessionsFilterApi;

  /// No description provided for @agentSessionsFilterCli.
  ///
  /// In zh, this message translates to:
  /// **'本机 CLI'**
  String get agentSessionsFilterCli;

  /// No description provided for @agentSessionsEmpty.
  ///
  /// In zh, this message translates to:
  /// **'暂无历史会话'**
  String get agentSessionsEmpty;

  /// No description provided for @agentSessionsTurnCount.
  ///
  /// In zh, this message translates to:
  /// **'{count} 轮'**
  String agentSessionsTurnCount(int count);

  /// No description provided for @agentSessionsRunningBadge.
  ///
  /// In zh, this message translates to:
  /// **'运行中'**
  String get agentSessionsRunningBadge;

  /// No description provided for @agentSessionsRenameTooltip.
  ///
  /// In zh, this message translates to:
  /// **'重命名'**
  String get agentSessionsRenameTooltip;

  /// No description provided for @agentSessionsRenameLabel.
  ///
  /// In zh, this message translates to:
  /// **'会话标题'**
  String get agentSessionsRenameLabel;

  /// No description provided for @agentSessionsDeleteTooltip.
  ///
  /// In zh, this message translates to:
  /// **'删除会话'**
  String get agentSessionsDeleteTooltip;

  /// No description provided for @agentSessionsDeleteRunningTooltip.
  ///
  /// In zh, this message translates to:
  /// **'运行中暂不可删除'**
  String get agentSessionsDeleteRunningTooltip;

  /// No description provided for @agentSessionsDeleteTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除会话？'**
  String get agentSessionsDeleteTitle;

  /// No description provided for @agentSessionsDeleteBody.
  ///
  /// In zh, this message translates to:
  /// **'确认删除「{title}」？此操作不可撤回。'**
  String agentSessionsDeleteBody(String title);

  /// No description provided for @agentSessionsDeleteSnapshotsLabel.
  ///
  /// In zh, this message translates to:
  /// **'同步清理关联改动记录'**
  String get agentSessionsDeleteSnapshotsLabel;

  /// No description provided for @agentSessionsClearFinishedBtn.
  ///
  /// In zh, this message translates to:
  /// **'清理已结束'**
  String get agentSessionsClearFinishedBtn;

  /// No description provided for @agentSessionsClearFinishedTitle.
  ///
  /// In zh, this message translates to:
  /// **'清理已结束会话？'**
  String get agentSessionsClearFinishedTitle;

  /// No description provided for @agentSessionsClearFinishedBody.
  ///
  /// In zh, this message translates to:
  /// **'将移除当前作品下全部未在运行的会话记录。'**
  String get agentSessionsClearFinishedBody;

  /// No description provided for @agentSessionsClearedToast.
  ///
  /// In zh, this message translates to:
  /// **'已清理 {count} 条会话'**
  String agentSessionsClearedToast(int count);

  /// No description provided for @agentSessionsSkippedRunningToast.
  ///
  /// In zh, this message translates to:
  /// **'已跳过 {count} 条运行中会话'**
  String agentSessionsSkippedRunningToast(int count);

  /// No description provided for @agentBackendApiShort.
  ///
  /// In zh, this message translates to:
  /// **'API'**
  String get agentBackendApiShort;

  /// No description provided for @agentBackendCliShort.
  ///
  /// In zh, this message translates to:
  /// **'CLI'**
  String get agentBackendCliShort;

  /// No description provided for @agentPermissionTooltip.
  ///
  /// In zh, this message translates to:
  /// **'权限档位'**
  String get agentPermissionTooltip;

  /// No description provided for @agentPermissionAutoApprove.
  ///
  /// In zh, this message translates to:
  /// **'自动允许'**
  String get agentPermissionAutoApprove;

  /// No description provided for @agentPermissionInteractive.
  ///
  /// In zh, this message translates to:
  /// **'每次询问'**
  String get agentPermissionInteractive;

  /// No description provided for @agentPermissionReadOnly.
  ///
  /// In zh, this message translates to:
  /// **'只读'**
  String get agentPermissionReadOnly;

  /// No description provided for @agentThoughtHeader.
  ///
  /// In zh, this message translates to:
  /// **'思考过程'**
  String get agentThoughtHeader;

  /// No description provided for @agentApprovalTitle.
  ///
  /// In zh, this message translates to:
  /// **'权限确认'**
  String get agentApprovalTitle;

  /// No description provided for @agentApprovalResolvedTag.
  ///
  /// In zh, this message translates to:
  /// **'已处理：{choice}'**
  String agentApprovalResolvedTag(String choice);

  /// No description provided for @agentApprovalAllowOnce.
  ///
  /// In zh, this message translates to:
  /// **'允许一次'**
  String get agentApprovalAllowOnce;

  /// No description provided for @agentApprovalAllowAlways.
  ///
  /// In zh, this message translates to:
  /// **'本会话允许'**
  String get agentApprovalAllowAlways;

  /// No description provided for @agentApprovalReject.
  ///
  /// In zh, this message translates to:
  /// **'拒绝'**
  String get agentApprovalReject;

  /// No description provided for @agentApprovalFailedToast.
  ///
  /// In zh, this message translates to:
  /// **'提交审批结果失败：{detail}'**
  String agentApprovalFailedToast(String detail);

  /// No description provided for @agentUserInputTitle.
  ///
  /// In zh, this message translates to:
  /// **'等待选择'**
  String get agentUserInputTitle;

  /// No description provided for @agentUserInputOptionalTag.
  ///
  /// In zh, this message translates to:
  /// **'选填'**
  String get agentUserInputOptionalTag;

  /// No description provided for @agentUserInputOtherOption.
  ///
  /// In zh, this message translates to:
  /// **'其他'**
  String get agentUserInputOtherOption;

  /// No description provided for @agentUserInputOtherHint.
  ///
  /// In zh, this message translates to:
  /// **'输入自定义内容'**
  String get agentUserInputOtherHint;

  /// No description provided for @agentUserInputInputHint.
  ///
  /// In zh, this message translates to:
  /// **'输入回答'**
  String get agentUserInputInputHint;

  /// No description provided for @agentUserInputBooleanYes.
  ///
  /// In zh, this message translates to:
  /// **'是'**
  String get agentUserInputBooleanYes;

  /// No description provided for @agentUserInputBooleanNo.
  ///
  /// In zh, this message translates to:
  /// **'否'**
  String get agentUserInputBooleanNo;

  /// No description provided for @agentUserInputSubmitBtn.
  ///
  /// In zh, this message translates to:
  /// **'提交'**
  String get agentUserInputSubmitBtn;

  /// No description provided for @agentUserInputSkipBtn.
  ///
  /// In zh, this message translates to:
  /// **'跳过'**
  String get agentUserInputSkipBtn;

  /// No description provided for @agentUserInputSubmittedTag.
  ///
  /// In zh, this message translates to:
  /// **'已提交'**
  String get agentUserInputSubmittedTag;

  /// No description provided for @agentUserInputSkippedTag.
  ///
  /// In zh, this message translates to:
  /// **'已跳过'**
  String get agentUserInputSkippedTag;

  /// No description provided for @agentUserInputSecretMasked.
  ///
  /// In zh, this message translates to:
  /// **'已隐藏'**
  String get agentUserInputSecretMasked;

  /// No description provided for @agentUserInputShowSecretTooltip.
  ///
  /// In zh, this message translates to:
  /// **'显示内容'**
  String get agentUserInputShowSecretTooltip;

  /// No description provided for @agentUserInputHideSecretTooltip.
  ///
  /// In zh, this message translates to:
  /// **'隐藏内容'**
  String get agentUserInputHideSecretTooltip;

  /// No description provided for @agentUserInputRangeHint.
  ///
  /// In zh, this message translates to:
  /// **'请选择 {min} 至 {max} 项'**
  String agentUserInputRangeHint(int min, int max);

  /// No description provided for @agentUserInputMinHint.
  ///
  /// In zh, this message translates to:
  /// **'至少选择 {min} 项'**
  String agentUserInputMinHint(int min);

  /// No description provided for @agentUserInputMaxHint.
  ///
  /// In zh, this message translates to:
  /// **'最多选择 {max} 项'**
  String agentUserInputMaxHint(int max);

  /// No description provided for @agentUserInputErrRequired.
  ///
  /// In zh, this message translates to:
  /// **'请填写此项'**
  String get agentUserInputErrRequired;

  /// No description provided for @agentUserInputErrOtherEmpty.
  ///
  /// In zh, this message translates to:
  /// **'请填写自定义内容'**
  String get agentUserInputErrOtherEmpty;

  /// No description provided for @agentUserInputErrTooFew.
  ///
  /// In zh, this message translates to:
  /// **'至少选择 {min} 项'**
  String agentUserInputErrTooFew(int min);

  /// No description provided for @agentUserInputErrTooMany.
  ///
  /// In zh, this message translates to:
  /// **'最多选择 {max} 项'**
  String agentUserInputErrTooMany(int max);

  /// No description provided for @agentUserInputErrInvalidInt.
  ///
  /// In zh, this message translates to:
  /// **'请输入整数'**
  String get agentUserInputErrInvalidInt;

  /// No description provided for @agentUserInputErrInvalidNum.
  ///
  /// In zh, this message translates to:
  /// **'请输入有效数值'**
  String get agentUserInputErrInvalidNum;

  /// No description provided for @agentUserInputErrInvalidOption.
  ///
  /// In zh, this message translates to:
  /// **'请选择有效选项'**
  String get agentUserInputErrInvalidOption;

  /// No description provided for @agentUserInputFailedToast.
  ///
  /// In zh, this message translates to:
  /// **'提交回答失败：{detail}'**
  String agentUserInputFailedToast(String detail);

  /// No description provided for @agentCliNotConfiguredBody.
  ///
  /// In zh, this message translates to:
  /// **'请在设置中选择本机 CLI 预设或填写自定义命令路径。'**
  String get agentCliNotConfiguredBody;

  /// No description provided for @markdownCopyCodeTooltip.
  ///
  /// In zh, this message translates to:
  /// **'复制代码'**
  String get markdownCopyCodeTooltip;

  /// No description provided for @markdownCodeCopiedTooltip.
  ///
  /// In zh, this message translates to:
  /// **'已复制'**
  String get markdownCodeCopiedTooltip;

  /// No description provided for @menuEditCut.
  ///
  /// In zh, this message translates to:
  /// **'剪切'**
  String get menuEditCut;

  /// No description provided for @menuEditCopy.
  ///
  /// In zh, this message translates to:
  /// **'复制'**
  String get menuEditCopy;

  /// No description provided for @menuEditPaste.
  ///
  /// In zh, this message translates to:
  /// **'粘贴'**
  String get menuEditPaste;

  /// No description provided for @menuEditSelectAll.
  ///
  /// In zh, this message translates to:
  /// **'全选'**
  String get menuEditSelectAll;

  /// No description provided for @agentCopyReplyTooltip.
  ///
  /// In zh, this message translates to:
  /// **'复制回复'**
  String get agentCopyReplyTooltip;

  /// No description provided for @ideExplorerSectionAuthorNotes.
  ///
  /// In zh, this message translates to:
  /// **'作者资料'**
  String get ideExplorerSectionAuthorNotes;

  /// No description provided for @ideExplorerSectionSourceMaterials.
  ///
  /// In zh, this message translates to:
  /// **'来源资料'**
  String get ideExplorerSectionSourceMaterials;

  /// No description provided for @ideActionRevealFolder.
  ///
  /// In zh, this message translates to:
  /// **'打开所在文件夹'**
  String get ideActionRevealFolder;

  /// No description provided for @ideActionImportSources.
  ///
  /// In zh, this message translates to:
  /// **'导入来源资料'**
  String get ideActionImportSources;

  /// No description provided for @ideImportSourcesDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'选择来源资料文件'**
  String get ideImportSourcesDialogTitle;

  /// No description provided for @ideToastImportedSources.
  ///
  /// In zh, this message translates to:
  /// **'已导入来源资料至当前作品（共 {count} 个文件）'**
  String ideToastImportedSources(int count);

  /// No description provided for @libraryNewStorageNote.
  ///
  /// In zh, this message translates to:
  /// **'未指定本地目录时，作品保存在应用数据目录中；创建后可随时点击「打开所在文件夹」或「导入来源资料」放入文件。'**
  String get libraryNewStorageNote;

  /// No description provided for @ideActionImportNewWork.
  ///
  /// In zh, this message translates to:
  /// **'导入新作品…'**
  String get ideActionImportNewWork;

  /// No description provided for @cardImportDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'导入角色卡'**
  String get cardImportDialogTitle;

  /// No description provided for @cardImportCardSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'待导入角色卡：「{title}」'**
  String cardImportCardSubtitle(String title);

  /// No description provided for @cardImportNoticeBoth.
  ///
  /// In zh, this message translates to:
  /// **'当前作品已有 {saves} 个存档，存在 {conflicts} 项同名冲突。'**
  String cardImportNoticeBoth(int saves, int conflicts);

  /// No description provided for @cardImportNoticeSaves.
  ///
  /// In zh, this message translates to:
  /// **'当前作品已有 {saves} 个存档，继续写入可能影响既有进度。'**
  String cardImportNoticeSaves(int saves);

  /// No description provided for @cardImportNoticeConflicts.
  ///
  /// In zh, this message translates to:
  /// **'检测到 {conflicts} 项同名冲突，请确认处理方式。'**
  String cardImportNoticeConflicts(int conflicts);

  /// No description provided for @cardImportIncomingSection.
  ///
  /// In zh, this message translates to:
  /// **'待导入内容'**
  String get cardImportIncomingSection;

  /// No description provided for @cardImportConflictsSection.
  ///
  /// In zh, this message translates to:
  /// **'同名冲突（{count}）'**
  String cardImportConflictsSection(int count);

  /// No description provided for @cardImportEmptyIncoming.
  ///
  /// In zh, this message translates to:
  /// **'未检测到新增内容'**
  String get cardImportEmptyIncoming;

  /// No description provided for @cardImportCountRoles.
  ///
  /// In zh, this message translates to:
  /// **'角色 {count}'**
  String cardImportCountRoles(int count);

  /// No description provided for @cardImportCountEntries.
  ///
  /// In zh, this message translates to:
  /// **'条目 {count}'**
  String cardImportCountEntries(int count);

  /// No description provided for @cardImportCountSettings.
  ///
  /// In zh, this message translates to:
  /// **'设定 {count}'**
  String cardImportCountSettings(int count);

  /// No description provided for @cardImportCountPresets.
  ///
  /// In zh, this message translates to:
  /// **'预设 {count}'**
  String cardImportCountPresets(int count);

  /// No description provided for @cardImportGroupRoles.
  ///
  /// In zh, this message translates to:
  /// **'角色'**
  String get cardImportGroupRoles;

  /// No description provided for @cardImportGroupEntries.
  ///
  /// In zh, this message translates to:
  /// **'条目'**
  String get cardImportGroupEntries;

  /// No description provided for @cardImportGroupSettings.
  ///
  /// In zh, this message translates to:
  /// **'设定'**
  String get cardImportGroupSettings;

  /// No description provided for @cardImportGroupPresets.
  ///
  /// In zh, this message translates to:
  /// **'规范预设'**
  String get cardImportGroupPresets;

  /// No description provided for @cardImportModeNewWorkTitle.
  ///
  /// In zh, this message translates to:
  /// **'新建独立作品'**
  String get cardImportModeNewWorkTitle;

  /// No description provided for @cardImportModeNewWorkDesc.
  ///
  /// In zh, this message translates to:
  /// **'作为新作品创建并切换打开，当前作品保持不变。'**
  String get cardImportModeNewWorkDesc;

  /// No description provided for @cardImportModeMergeTitle.
  ///
  /// In zh, this message translates to:
  /// **'并入当前作品'**
  String get cardImportModeMergeTitle;

  /// No description provided for @cardImportModeMergeDesc.
  ///
  /// In zh, this message translates to:
  /// **'保留当前卡面、基础设定与存档，仅合入新增内容。'**
  String get cardImportModeMergeDesc;

  /// No description provided for @cardImportConflictSkip.
  ///
  /// In zh, this message translates to:
  /// **'跳过同名项'**
  String get cardImportConflictSkip;

  /// No description provided for @cardImportConflictRename.
  ///
  /// In zh, this message translates to:
  /// **'加后缀共存'**
  String get cardImportConflictRename;

  /// No description provided for @cardImportModeOverwriteTitle.
  ///
  /// In zh, this message translates to:
  /// **'覆盖同名内容'**
  String get cardImportModeOverwriteTitle;

  /// No description provided for @cardImportModeOverwriteDesc.
  ///
  /// In zh, this message translates to:
  /// **'替换列出的同名角色或设定，可能影响已有存档。'**
  String get cardImportModeOverwriteDesc;

  /// No description provided for @cardImportConfirmNewWork.
  ///
  /// In zh, this message translates to:
  /// **'新建作品'**
  String get cardImportConfirmNewWork;

  /// No description provided for @cardImportConfirmMerge.
  ///
  /// In zh, this message translates to:
  /// **'确认并入'**
  String get cardImportConfirmMerge;

  /// No description provided for @cardImportConfirmOverwrite.
  ///
  /// In zh, this message translates to:
  /// **'确认覆盖'**
  String get cardImportConfirmOverwrite;

  /// No description provided for @cardImportToastMergedSkip.
  ///
  /// In zh, this message translates to:
  /// **'已并入「{title}」：写入 {written} 项，跳过 {skipped} 项'**
  String cardImportToastMergedSkip(String title, int written, int skipped);

  /// No description provided for @cardImportToastMergedRename.
  ///
  /// In zh, this message translates to:
  /// **'已并入「{title}」：写入 {written} 项，改名 {renamed} 项'**
  String cardImportToastMergedRename(String title, int written, int renamed);

  /// No description provided for @cardImportToastOverwritten.
  ///
  /// In zh, this message translates to:
  /// **'已导入「{title}」：写入 {written} 项，覆盖 {overwritten} 项'**
  String cardImportToastOverwritten(String title, int written, int overwritten);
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
      <String>['en', 'zh'].contains(locale.languageCode);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}

AppLocalizations lookupAppLocalizations(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'en':
      return AppLocalizationsEn();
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
