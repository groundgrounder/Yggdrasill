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
  /// **'游玩'**
  String get worldModePlay;

  /// No description provided for @worldModeNovel.
  ///
  /// In zh, this message translates to:
  /// **'写作'**
  String get worldModeNovel;

  /// No description provided for @novelTitleFallback.
  ///
  /// In zh, this message translates to:
  /// **'小说写作'**
  String get novelTitleFallback;

  /// No description provided for @novelDrawerTooltip.
  ///
  /// In zh, this message translates to:
  /// **'章节目录与番外'**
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
  /// **'开启你的世界书小说'**
  String get novelEmptyTitle;

  /// No description provided for @novelEmptyBody.
  ///
  /// In zh, this message translates to:
  /// **'全部稿件独立存放在世界目录的「小说/」中，严格零污染世界书校验与成品角色卡导出。'**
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
  /// **'在此专注写作…支持 Markdown 段落、二级标题与引用块。'**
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
  /// **'配置世界线、时间锚点与 POV 视点'**
  String get novelAnchorEditTooltip;

  /// No description provided for @novelAnchorOmniscient.
  ///
  /// In zh, this message translates to:
  /// **'全知视角'**
  String get novelAnchorOmniscient;

  /// No description provided for @novelAnchorPovLabel.
  ///
  /// In zh, this message translates to:
  /// **'POV：{name}'**
  String novelAnchorPovLabel(String name);

  /// No description provided for @novelAnchorMainBranch.
  ///
  /// In zh, this message translates to:
  /// **'主线'**
  String get novelAnchorMainBranch;

  /// No description provided for @novelAnchorTimeUnset.
  ///
  /// In zh, this message translates to:
  /// **'未设时间锚点'**
  String get novelAnchorTimeUnset;

  /// No description provided for @novelSourceFloorTag.
  ///
  /// In zh, this message translates to:
  /// **'改编自第 {from}–{to} 楼'**
  String novelSourceFloorTag(int from, int to);

  /// No description provided for @novelToolPovContinue.
  ///
  /// In zh, this message translates to:
  /// **'POV 续写'**
  String get novelToolPovContinue;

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
  /// **'POV 零剧透续写草稿（已屏蔽 {count} 项未来事件）'**
  String novelStreamingBannerTitle(int count);

  /// No description provided for @novelStreamingRunning.
  ///
  /// In zh, this message translates to:
  /// **'正在按视点约束续写…'**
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

  /// No description provided for @novelContinueInstructionHint.
  ///
  /// In zh, this message translates to:
  /// **'可选：补充本次续写走向或氛围提示…'**
  String get novelContinueInstructionHint;

  /// No description provided for @novelModelNotConfiguredBody.
  ///
  /// In zh, this message translates to:
  /// **'你可随时写作、配置锚点与运行确定性防吃书快检；如需使用 POV 流式续写、AI 深度校对或游玩记录润色改编，请先配置模型连接。'**
  String get novelModelNotConfiguredBody;

  /// No description provided for @novelDrawerHeaderBookMeta.
  ///
  /// In zh, this message translates to:
  /// **'书目设置'**
  String get novelDrawerHeaderBookMeta;

  /// No description provided for @novelDrawerAdaptFromPlay.
  ///
  /// In zh, this message translates to:
  /// **'从游玩记录改编成章'**
  String get novelDrawerAdaptFromPlay;

  /// No description provided for @novelDrawerMainSection.
  ///
  /// In zh, this message translates to:
  /// **'主线章节'**
  String get novelDrawerMainSection;

  /// No description provided for @novelDrawerWhatIfSection.
  ///
  /// In zh, this message translates to:
  /// **'What-If 平行番外'**
  String get novelDrawerWhatIfSection;

  /// No description provided for @novelDrawerNewChapter.
  ///
  /// In zh, this message translates to:
  /// **'新建章'**
  String get novelDrawerNewChapter;

  /// No description provided for @novelDrawerNewBranch.
  ///
  /// In zh, this message translates to:
  /// **'新建番外'**
  String get novelDrawerNewBranch;

  /// No description provided for @novelDrawerEmptyBranch.
  ///
  /// In zh, this message translates to:
  /// **'暂无章节，点击右上角新建'**
  String get novelDrawerEmptyBranch;

  /// No description provided for @novelDrawerEmptyWhatIf.
  ///
  /// In zh, this message translates to:
  /// **'创建平行分支番外，基于不同历史抉择推演另一条故事线。'**
  String get novelDrawerEmptyWhatIf;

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
  /// **'例如：第一章 · 涿县榜文'**
  String get novelDialogChapterTitleHint;

  /// No description provided for @novelDialogDeleteChapterTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除章节？'**
  String get novelDialogDeleteChapterTitle;

  /// No description provided for @novelDialogDeleteChapterBody.
  ///
  /// In zh, this message translates to:
  /// **'将从「小说/」永久移除《{title}》及其正文文件，不影响世界书本体。'**
  String novelDialogDeleteChapterBody(String title);

  /// No description provided for @novelDialogNewBranchTitle.
  ///
  /// In zh, this message translates to:
  /// **'新建 What-If 平行番外'**
  String get novelDialogNewBranchTitle;

  /// No description provided for @novelDialogEditBranchTitle.
  ///
  /// In zh, this message translates to:
  /// **'编辑 What-If 番外'**
  String get novelDialogEditBranchTitle;

  /// No description provided for @novelDialogBranchTitleLabel.
  ///
  /// In zh, this message translates to:
  /// **'番外标题'**
  String get novelDialogBranchTitleLabel;

  /// No description provided for @novelDialogBranchTitleHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：假如桃园未结义'**
  String get novelDialogBranchTitleHint;

  /// No description provided for @novelDialogBranchPremiseLabel.
  ///
  /// In zh, this message translates to:
  /// **'假设前提与分歧说明'**
  String get novelDialogBranchPremiseLabel;

  /// No description provided for @novelDialogBranchPremiseHint.
  ///
  /// In zh, this message translates to:
  /// **'描述该平行分支与主线的关键转折…'**
  String get novelDialogBranchPremiseHint;

  /// No description provided for @novelDialogBranchBaseTimeLabel.
  ///
  /// In zh, this message translates to:
  /// **'派生基准时间'**
  String get novelDialogBranchBaseTimeLabel;

  /// No description provided for @novelDialogBranchExcludeEventsLabel.
  ///
  /// In zh, this message translates to:
  /// **'设为「未发生」的历史事件（可选）'**
  String get novelDialogBranchExcludeEventsLabel;

  /// No description provided for @novelDialogDeleteBranchTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除番外分支？'**
  String get novelDialogDeleteBranchTitle;

  /// No description provided for @novelDialogDeleteBranchBody.
  ///
  /// In zh, this message translates to:
  /// **'将删除番外分支「{title}」及其下属全部章节。'**
  String novelDialogDeleteBranchBody(String title);

  /// No description provided for @novelDialogBookMetaTitle.
  ///
  /// In zh, this message translates to:
  /// **'书目与默认文风'**
  String get novelDialogBookMetaTitle;

  /// No description provided for @novelDialogBookTitleLabel.
  ///
  /// In zh, this message translates to:
  /// **'书名'**
  String get novelDialogBookTitleLabel;

  /// No description provided for @novelDialogAuthorNoteLabel.
  ///
  /// In zh, this message translates to:
  /// **'作者注（导出成书时附于卷首）'**
  String get novelDialogAuthorNoteLabel;

  /// No description provided for @novelDialogDefaultStyleLabel.
  ///
  /// In zh, this message translates to:
  /// **'默认写作风格指引'**
  String get novelDialogDefaultStyleLabel;

  /// No description provided for @novelAnchorSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'章节锚点与场景大纲'**
  String get novelAnchorSheetTitle;

  /// No description provided for @novelAnchorFieldWorldline.
  ///
  /// In zh, this message translates to:
  /// **'绑定世界线'**
  String get novelAnchorFieldWorldline;

  /// No description provided for @novelAnchorFieldTime.
  ///
  /// In zh, this message translates to:
  /// **'时间锚点'**
  String get novelAnchorFieldTime;

  /// No description provided for @novelAnchorFieldEvent.
  ///
  /// In zh, this message translates to:
  /// **'关联锚点事件（可选）'**
  String get novelAnchorFieldEvent;

  /// No description provided for @novelAnchorFieldPov.
  ///
  /// In zh, this message translates to:
  /// **'叙事 POV 视点'**
  String get novelAnchorFieldPov;

  /// No description provided for @novelAnchorFieldTargetEvent.
  ///
  /// In zh, this message translates to:
  /// **'目标铺垫事件（可选）'**
  String get novelAnchorFieldTargetEvent;

  /// No description provided for @novelAnchorFieldOutline.
  ///
  /// In zh, this message translates to:
  /// **'本章场景大纲'**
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
  /// **'保存锚点配置'**
  String get novelAnchorSaveAction;

  /// No description provided for @novelAnchorSavedToast.
  ///
  /// In zh, this message translates to:
  /// **'已更新章节锚点与大纲'**
  String get novelAnchorSavedToast;

  /// No description provided for @novelCheckSheetTitle.
  ///
  /// In zh, this message translates to:
  /// **'防吃书校对'**
  String get novelCheckSheetTitle;

  /// No description provided for @novelCheckDeterministicHeader.
  ///
  /// In zh, this message translates to:
  /// **'确定性规则快检（零延迟）'**
  String get novelCheckDeterministicHeader;

  /// No description provided for @novelCheckStatsSummary.
  ///
  /// In zh, this message translates to:
  /// **'已扫描 {events} 项未来事件与 {characters} 组角色档案'**
  String novelCheckStatsSummary(int events, int characters);

  /// No description provided for @novelCheckAllClearTitle.
  ///
  /// In zh, this message translates to:
  /// **'确定性规则快检全部通过'**
  String get novelCheckAllClearTitle;

  /// No description provided for @novelCheckAllClearBody.
  ///
  /// In zh, this message translates to:
  /// **'当前正文未命中未来事件剧透、超前纪年日期或角色状态硬冲突。'**
  String get novelCheckAllClearBody;

  /// No description provided for @novelCheckDeepHeader.
  ///
  /// In zh, this message translates to:
  /// **'AI 深度语义校对'**
  String get novelCheckDeepHeader;

  /// No description provided for @novelCheckRunDeepAction.
  ///
  /// In zh, this message translates to:
  /// **'运行 AI 深度校对'**
  String get novelCheckRunDeepAction;

  /// No description provided for @novelCheckDeepRunning.
  ///
  /// In zh, this message translates to:
  /// **'正在调用后台模型深度核对…'**
  String get novelCheckDeepRunning;

  /// No description provided for @novelCheckDeepEmpty.
  ///
  /// In zh, this message translates to:
  /// **'AI 深度校对未发现明显的口吻走样或视点越界问题。'**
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
  /// **'硬冲突'**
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
  /// **'当前视点可见人物'**
  String get novelWorldRefCharactersTitle;

  /// No description provided for @novelWorldRefEventsTitle.
  ///
  /// In zh, this message translates to:
  /// **'锚点前已发生事件'**
  String get novelWorldRefEventsTitle;

  /// No description provided for @novelWorldRefPovTag.
  ///
  /// In zh, this message translates to:
  /// **'当前 POV'**
  String get novelWorldRefPovTag;

  /// No description provided for @novelWorldRefParticipatedTag.
  ///
  /// In zh, this message translates to:
  /// **'视点亲历'**
  String get novelWorldRefParticipatedTag;

  /// No description provided for @novelWorldRefEmptyEvents.
  ///
  /// In zh, this message translates to:
  /// **'截至当前锚点，尚无已封卷的历史事件。'**
  String get novelWorldRefEmptyEvents;

  /// No description provided for @novelWorldRefEmptyChars.
  ///
  /// In zh, this message translates to:
  /// **'当前视点下暂无可见角色档案。'**
  String get novelWorldRefEmptyChars;

  /// No description provided for @novelAdaptTitle.
  ///
  /// In zh, this message translates to:
  /// **'从游玩记录改编成章'**
  String get novelAdaptTitle;

  /// No description provided for @novelAdaptSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'选取游玩存档与楼层区间，由内核自动规划分章草案并流式润色为小说正文。'**
  String get novelAdaptSubtitle;

  /// No description provided for @novelAdaptSaveLabel.
  ///
  /// In zh, this message translates to:
  /// **'来源游玩存档'**
  String get novelAdaptSaveLabel;

  /// No description provided for @novelAdaptFromFloor.
  ///
  /// In zh, this message translates to:
  /// **'起始楼层'**
  String get novelAdaptFromFloor;

  /// No description provided for @novelAdaptToFloor.
  ///
  /// In zh, this message translates to:
  /// **'结束楼层'**
  String get novelAdaptToFloor;

  /// No description provided for @novelAdaptStyleLabel.
  ///
  /// In zh, this message translates to:
  /// **'改编文风偏好'**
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
  /// **'推荐分章草案（点选待润色区段）'**
  String get novelAdaptPlanSectionTitle;

  /// No description provided for @novelAdaptSectionFloorSpan.
  ///
  /// In zh, this message translates to:
  /// **'第 {from}–{to} 楼 · 共 {count} 楼'**
  String novelAdaptSectionFloorSpan(int from, int to, int count);

  /// No description provided for @novelAdaptGenerateAction.
  ///
  /// In zh, this message translates to:
  /// **'流式润色并入库新章'**
  String get novelAdaptGenerateAction;

  /// No description provided for @novelAdaptGenerating.
  ///
  /// In zh, this message translates to:
  /// **'正在流式润色改编…'**
  String get novelAdaptGenerating;

  /// No description provided for @novelAdaptCreatedToast.
  ///
  /// In zh, this message translates to:
  /// **'已将改编成稿入库为新章：《{title}》'**
  String novelAdaptCreatedToast(String title);

  /// No description provided for @novelExportDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'导出成书'**
  String get novelExportDialogTitle;

  /// No description provided for @novelExportScopeLabel.
  ///
  /// In zh, this message translates to:
  /// **'导出范围'**
  String get novelExportScopeLabel;

  /// No description provided for @novelExportScopeMain.
  ///
  /// In zh, this message translates to:
  /// **'主线全书'**
  String get novelExportScopeMain;

  /// No description provided for @novelExportScopeAll.
  ///
  /// In zh, this message translates to:
  /// **'全书（含番外）'**
  String get novelExportScopeAll;

  /// No description provided for @novelExportScopeCurrentChapter.
  ///
  /// In zh, this message translates to:
  /// **'仅当前章'**
  String get novelExportScopeCurrentChapter;

  /// No description provided for @novelExportScopeBranch.
  ///
  /// In zh, this message translates to:
  /// **'番外：{title}'**
  String novelExportScopeBranch(String title);

  /// No description provided for @novelExportFormatLabel.
  ///
  /// In zh, this message translates to:
  /// **'导出格式'**
  String get novelExportFormatLabel;

  /// No description provided for @novelExportFormatMd.
  ///
  /// In zh, this message translates to:
  /// **'Markdown（.md）'**
  String get novelExportFormatMd;

  /// No description provided for @novelExportFormatEpub.
  ///
  /// In zh, this message translates to:
  /// **'标准电子书（EPUB 3）'**
  String get novelExportFormatEpub;

  /// No description provided for @novelExportFormatTxt.
  ///
  /// In zh, this message translates to:
  /// **'纯文本（.txt）'**
  String get novelExportFormatTxt;

  /// No description provided for @novelExportAction.
  ///
  /// In zh, this message translates to:
  /// **'导出成稿'**
  String get novelExportAction;

  /// No description provided for @novelExportSuccess.
  ///
  /// In zh, this message translates to:
  /// **'已导出 {chapters} 章（{kb} KB）至 {path}'**
  String novelExportSuccess(int chapters, String kb, String path);

  /// No description provided for @libraryDesktopIdeSectionTitle.
  ///
  /// In zh, this message translates to:
  /// **'桌面创作工作台'**
  String get libraryDesktopIdeSectionTitle;

  /// No description provided for @libraryDesktopIdeSectionLead.
  ///
  /// In zh, this message translates to:
  /// **'直接打开或新建本地世界书项目目录，与 CLI、Git 及外部工具实时互通'**
  String get libraryDesktopIdeSectionLead;

  /// No description provided for @libraryActionOpenLocalProject.
  ///
  /// In zh, this message translates to:
  /// **'打开本地项目'**
  String get libraryActionOpenLocalProject;

  /// No description provided for @libraryActionNewLocalProject.
  ///
  /// In zh, this message translates to:
  /// **'新建本地项目'**
  String get libraryActionNewLocalProject;

  /// No description provided for @libraryRecentLocalProjectsTitle.
  ///
  /// In zh, this message translates to:
  /// **'最近打开的本地项目'**
  String get libraryRecentLocalProjectsTitle;

  /// No description provided for @libraryRecentLocalFileCount.
  ///
  /// In zh, this message translates to:
  /// **'{count} 个文件'**
  String libraryRecentLocalFileCount(int count);

  /// No description provided for @libraryMenuOpenInIde.
  ///
  /// In zh, this message translates to:
  /// **'在 IDE 中打开'**
  String get libraryMenuOpenInIde;

  /// No description provided for @libraryNewLocalDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'新建本地世界书项目'**
  String get libraryNewLocalDialogTitle;

  /// No description provided for @libraryNewLocalDirLabel.
  ///
  /// In zh, this message translates to:
  /// **'目标项目目录路径'**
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

  /// No description provided for @libraryNewLocalTitleLabel.
  ///
  /// In zh, this message translates to:
  /// **'项目名称'**
  String get libraryNewLocalTitleLabel;

  /// No description provided for @libraryNewLocalTitleHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：青岚纪事'**
  String get libraryNewLocalTitleHint;

  /// No description provided for @libraryNewLocalCreateAction.
  ///
  /// In zh, this message translates to:
  /// **'初始化并进入 IDE'**
  String get libraryNewLocalCreateAction;

  /// No description provided for @libraryOpenLocalDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'选择世界书项目目录'**
  String get libraryOpenLocalDialogTitle;

  /// No description provided for @ideBackToLibrary.
  ///
  /// In zh, this message translates to:
  /// **'返回世界书架'**
  String get ideBackToLibrary;

  /// No description provided for @ideToggleExplorer.
  ///
  /// In zh, this message translates to:
  /// **'折叠或展开资源管理器'**
  String get ideToggleExplorer;

  /// No description provided for @ideToggleBottomPanel.
  ///
  /// In zh, this message translates to:
  /// **'折叠或展开底部面板'**
  String get ideToggleBottomPanel;

  /// No description provided for @ideSearchBoxPlaceholder.
  ///
  /// In zh, this message translates to:
  /// **'跳转文件、实体或命令…'**
  String get ideSearchBoxPlaceholder;

  /// No description provided for @ideSearchShortcutHint.
  ///
  /// In zh, this message translates to:
  /// **'Ctrl+P'**
  String get ideSearchShortcutHint;

  /// No description provided for @ideStatusCapsule.
  ///
  /// In zh, this message translates to:
  /// **'{errors} 错误 · {hints} 提示'**
  String ideStatusCapsule(int errors, int hints);

  /// No description provided for @ideStatusClean.
  ///
  /// In zh, this message translates to:
  /// **'0 错误 · {hints} 提示'**
  String ideStatusClean(int hints);

  /// No description provided for @ideToolsMenuTooltip.
  ///
  /// In zh, this message translates to:
  /// **'规范工具与打包'**
  String get ideToolsMenuTooltip;

  /// No description provided for @ideToolInspectNow.
  ///
  /// In zh, this message translates to:
  /// **'重新全量检查'**
  String get ideToolInspectNow;

  /// No description provided for @ideToolNewEntity.
  ///
  /// In zh, this message translates to:
  /// **'新建规范实体…'**
  String get ideToolNewEntity;

  /// No description provided for @ideToolFormatPreview.
  ///
  /// In zh, this message translates to:
  /// **'全库格式化预览'**
  String get ideToolFormatPreview;

  /// No description provided for @ideToolMigratePreview.
  ///
  /// In zh, this message translates to:
  /// **'档案分层迁移预览'**
  String get ideToolMigratePreview;

  /// No description provided for @ideToolImportCard.
  ///
  /// In zh, this message translates to:
  /// **'导入旧卡至当前目录…'**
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

  /// No description provided for @ideReserved4bTooltip.
  ///
  /// In zh, this message translates to:
  /// **'可视化画布与内置终端预留区'**
  String get ideReserved4bTooltip;

  /// No description provided for @ideUnsavedCountBadge.
  ///
  /// In zh, this message translates to:
  /// **'{count} 项未保存'**
  String ideUnsavedCountBadge(int count);

  /// No description provided for @ideExplorerTitle.
  ///
  /// In zh, this message translates to:
  /// **'资源管理器'**
  String get ideExplorerTitle;

  /// No description provided for @ideExplorerFilterHint.
  ///
  /// In zh, this message translates to:
  /// **'筛选文件路径…'**
  String get ideExplorerFilterHint;

  /// No description provided for @ideExplorerNewEntityTooltip.
  ///
  /// In zh, this message translates to:
  /// **'新建规范实体'**
  String get ideExplorerNewEntityTooltip;

  /// No description provided for @ideExplorerRefreshTooltip.
  ///
  /// In zh, this message translates to:
  /// **'重新扫描磁盘'**
  String get ideExplorerRefreshTooltip;

  /// No description provided for @ideExplorerSectionWorldbook.
  ///
  /// In zh, this message translates to:
  /// **'世界书'**
  String get ideExplorerSectionWorldbook;

  /// No description provided for @ideExplorerSectionFace.
  ///
  /// In zh, this message translates to:
  /// **'卡面配置'**
  String get ideExplorerSectionFace;

  /// No description provided for @ideExplorerSectionAppearance.
  ///
  /// In zh, this message translates to:
  /// **'外观主题'**
  String get ideExplorerSectionAppearance;

  /// No description provided for @ideExplorerSectionNovel.
  ///
  /// In zh, this message translates to:
  /// **'小说稿件'**
  String get ideExplorerSectionNovel;

  /// No description provided for @ideExplorerSectionConfig.
  ///
  /// In zh, this message translates to:
  /// **'运行配置'**
  String get ideExplorerSectionConfig;

  /// No description provided for @ideExplorerEmptyFilter.
  ///
  /// In zh, this message translates to:
  /// **'未找到匹配的文件'**
  String get ideExplorerEmptyFilter;

  /// No description provided for @ideExplorerMenuNewHere.
  ///
  /// In zh, this message translates to:
  /// **'新建规范实体'**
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
  /// **'查看改动 Diff'**
  String get ideExplorerMenuDiff;

  /// No description provided for @ideEmptyStageTitle.
  ///
  /// In zh, this message translates to:
  /// **'从左侧打开文件，或按 ⌘P / Ctrl+P 语义跳转'**
  String get ideEmptyStageTitle;

  /// No description provided for @ideEmptyStageBody.
  ///
  /// In zh, this message translates to:
  /// **'纯 Dart 原生 Yggdrasill YAML 编辑器，支持温润语法高亮、块折叠、实体引用自动补全、F12 跳转定义、结构化表单双切与实时规范诊断。'**
  String get ideEmptyStageBody;

  /// No description provided for @ideViewYaml.
  ///
  /// In zh, this message translates to:
  /// **'YAML 源码'**
  String get ideViewYaml;

  /// No description provided for @ideViewForm.
  ///
  /// In zh, this message translates to:
  /// **'结构化表单'**
  String get ideViewForm;

  /// No description provided for @ideViewDiff.
  ///
  /// In zh, this message translates to:
  /// **'Diff 对比'**
  String get ideViewDiff;

  /// No description provided for @ideActionSoftWrap.
  ///
  /// In zh, this message translates to:
  /// **'软换行'**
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
  /// **'磁盘文件已被外部工具更新'**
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
  /// **'查看 Diff'**
  String get ideExternalViewDiff;

  /// No description provided for @ideFoldLinesIndicator.
  ///
  /// In zh, this message translates to:
  /// **'已折叠 {count} 行'**
  String ideFoldLinesIndicator(int count);

  /// No description provided for @ideAutocompleteTitle.
  ///
  /// In zh, this message translates to:
  /// **'实体引用补全'**
  String get ideAutocompleteTitle;

  /// No description provided for @ideAutocompleteEmpty.
  ///
  /// In zh, this message translates to:
  /// **'暂无匹配实体'**
  String get ideAutocompleteEmpty;

  /// No description provided for @ideGotoDefNotFound.
  ///
  /// In zh, this message translates to:
  /// **'未在符号表中找到「{token}」的定义'**
  String ideGotoDefNotFound(String token);

  /// No description provided for @ideFormExtraFieldsNotice.
  ///
  /// In zh, this message translates to:
  /// **'已无损保留 {count} 项扩展字段及文档头部注释，修改并回写 YAML 绝不丢失。'**
  String ideFormExtraFieldsNotice(int count);

  /// No description provided for @ideFormUnsupportedTitle.
  ///
  /// In zh, this message translates to:
  /// **'当前文件暂无法切换结构化表单'**
  String get ideFormUnsupportedTitle;

  /// No description provided for @ideFormBackToYaml.
  ///
  /// In zh, this message translates to:
  /// **'返回 YAML 源码修复'**
  String get ideFormBackToYaml;

  /// No description provided for @ideFormAddItem.
  ///
  /// In zh, this message translates to:
  /// **'添加'**
  String get ideFormAddItem;

  /// No description provided for @ideFormPickRef.
  ///
  /// In zh, this message translates to:
  /// **'选取实体'**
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
  /// **'磁盘原稿 vs 当前编辑缓冲'**
  String get ideDiffTitleDiskVsBuffer;

  /// No description provided for @ideDiffTitleToolPreview.
  ///
  /// In zh, this message translates to:
  /// **'{tool} 变更预览：{path}'**
  String ideDiffTitleToolPreview(String tool, String path);

  /// No description provided for @ideDiffLeftDisk.
  ///
  /// In zh, this message translates to:
  /// **'磁盘原稿'**
  String get ideDiffLeftDisk;

  /// No description provided for @ideDiffRightBuffer.
  ///
  /// In zh, this message translates to:
  /// **'当前缓冲'**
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
  /// **'两份文本完全一致，暂无差异。'**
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
  /// **'工具输出'**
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
  /// **'筛选规则码或说明…'**
  String get ideDiagSearchHint;

  /// No description provided for @ideDiagEmpty.
  ///
  /// In zh, this message translates to:
  /// **'当前筛选条件下零诊断，世界书规范状态良好。'**
  String get ideDiagEmpty;

  /// No description provided for @ideDiagSendToTerminal.
  ///
  /// In zh, this message translates to:
  /// **'发往终端'**
  String get ideDiagSendToTerminal;

  /// No description provided for @ideToolOutputEmpty.
  ///
  /// In zh, this message translates to:
  /// **'尚未运行全库格式化或档案迁移任务，可从右上角「规范工具」发起预览。'**
  String get ideToolOutputEmpty;

  /// No description provided for @ideToolFormatName.
  ///
  /// In zh, this message translates to:
  /// **'全库规范格式化'**
  String get ideToolFormatName;

  /// No description provided for @ideToolMigrateName.
  ///
  /// In zh, this message translates to:
  /// **'角色档案分层迁移'**
  String get ideToolMigrateName;

  /// No description provided for @ideToolSummaryLine.
  ///
  /// In zh, this message translates to:
  /// **'扫描 {scanned} 项 · 变更 {changed} 个文件 · 异常 {errors} 项'**
  String ideToolSummaryLine(int scanned, int changed, int errors);

  /// No description provided for @ideToolApplyAll.
  ///
  /// In zh, this message translates to:
  /// **'一键应用全部变更'**
  String get ideToolApplyAll;

  /// No description provided for @ideToolAppliedBadge.
  ///
  /// In zh, this message translates to:
  /// **'已应用落盘'**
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
  /// **'输入文件名、实体名称或 > 命令…'**
  String get idePaletteSearchHint;

  /// No description provided for @idePaletteEmpty.
  ///
  /// In zh, this message translates to:
  /// **'未找到匹配的文件、实体或命令'**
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
  /// **'↑↓ 导航 · Enter 跳转 · Esc 关闭'**
  String get idePaletteHintKeys;

  /// No description provided for @ideNewEntityDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'新建规范实体'**
  String get ideNewEntityDialogTitle;

  /// No description provided for @ideNewEntityKindLabel.
  ///
  /// In zh, this message translates to:
  /// **'实体类型'**
  String get ideNewEntityKindLabel;

  /// No description provided for @ideNewEntityIdLabel.
  ///
  /// In zh, this message translates to:
  /// **'实体 ID / 标识'**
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
  /// **'创建并打开'**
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
  /// **'角色分期档案'**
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
  /// **'卡面配置'**
  String get ideEntityKindFace;

  /// No description provided for @ideRenameDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'重命名文件'**
  String get ideRenameDialogTitle;

  /// No description provided for @ideRenamePathLabel.
  ///
  /// In zh, this message translates to:
  /// **'新相对路径'**
  String get ideRenamePathLabel;

  /// No description provided for @ideDeleteDialogTitle.
  ///
  /// In zh, this message translates to:
  /// **'删除受管文件？'**
  String get ideDeleteDialogTitle;

  /// No description provided for @ideDeleteDialogBody.
  ///
  /// In zh, this message translates to:
  /// **'将从本地项目目录永久移除「{path}」，此操作不可撤销。'**
  String ideDeleteDialogBody(String path);

  /// No description provided for @ideToastSaved.
  ///
  /// In zh, this message translates to:
  /// **'已保存 {path}'**
  String ideToastSaved(String path);

  /// No description provided for @ideToastCreated.
  ///
  /// In zh, this message translates to:
  /// **'已创建规范实体：{path}'**
  String ideToastCreated(String path);

  /// No description provided for @ideToastFormattedFile.
  ///
  /// In zh, this message translates to:
  /// **'已按规范格式化当前文件'**
  String get ideToastFormattedFile;

  /// No description provided for @ideToastBatchApplied.
  ///
  /// In zh, this message translates to:
  /// **'已原子落盘 {count} 项变更并重新检查'**
  String ideToastBatchApplied(int count);

  /// No description provided for @ideToastImportedCard.
  ///
  /// In zh, this message translates to:
  /// **'已拆包旧卡至当前目录（共 {count} 个文件）'**
  String ideToastImportedCard(int count);

  /// No description provided for @ideToastExported.
  ///
  /// In zh, this message translates to:
  /// **'已导出至 {path}（{kb} KiB）'**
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

  /// No description provided for @ideModeCreate.
  ///
  /// In zh, this message translates to:
  /// **'创作'**
  String get ideModeCreate;

  /// No description provided for @ideModeVisuals.
  ///
  /// In zh, this message translates to:
  /// **'可视化'**
  String get ideModeVisuals;

  /// No description provided for @ideModePlay.
  ///
  /// In zh, this message translates to:
  /// **'游玩'**
  String get ideModePlay;

  /// No description provided for @ideModeWrite.
  ///
  /// In zh, this message translates to:
  /// **'写作'**
  String get ideModeWrite;

  /// No description provided for @ideToggleRightDock.
  ///
  /// In zh, this message translates to:
  /// **'折叠或展开右侧停靠栏'**
  String get ideToggleRightDock;

  /// No description provided for @ideRightDockVisuals.
  ///
  /// In zh, this message translates to:
  /// **'可视化侧览'**
  String get ideRightDockVisuals;

  /// No description provided for @ideRightDockTerminal.
  ///
  /// In zh, this message translates to:
  /// **'终端侧栏'**
  String get ideRightDockTerminal;

  /// No description provided for @ideVisWorldTree.
  ///
  /// In zh, this message translates to:
  /// **'世界主树'**
  String get ideVisWorldTree;

  /// No description provided for @ideVisRelationGraph.
  ///
  /// In zh, this message translates to:
  /// **'关系图'**
  String get ideVisRelationGraph;

  /// No description provided for @ideVisCharacterProfiles.
  ///
  /// In zh, this message translates to:
  /// **'角色分期档案'**
  String get ideVisCharacterProfiles;

  /// No description provided for @ideVisWhatIf.
  ///
  /// In zh, this message translates to:
  /// **'What-If 推演'**
  String get ideVisWhatIf;

  /// No description provided for @ideVisContextPreview.
  ///
  /// In zh, this message translates to:
  /// **'上下文路由预览'**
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
  /// **'正在构建世界书可视化数据…'**
  String get ideVisLoading;

  /// No description provided for @ideVisEmpty.
  ///
  /// In zh, this message translates to:
  /// **'当前世界书暂无可展示的数据'**
  String get ideVisEmpty;

  /// No description provided for @ideVisAllWorldlines.
  ///
  /// In zh, this message translates to:
  /// **'全部世界线'**
  String get ideVisAllWorldlines;

  /// No description provided for @ideVisSearchEventsHint.
  ///
  /// In zh, this message translates to:
  /// **'搜索事件标题、ID 或参与者…'**
  String get ideVisSearchEventsHint;

  /// No description provided for @ideVisZoomFitAll.
  ///
  /// In zh, this message translates to:
  /// **'全览适配'**
  String get ideVisZoomFitAll;

  /// No description provided for @ideVisDensityAuto.
  ///
  /// In zh, this message translates to:
  /// **'自动密度'**
  String get ideVisDensityAuto;

  /// No description provided for @ideVisDensityMicro.
  ///
  /// In zh, this message translates to:
  /// **'极简点'**
  String get ideVisDensityMicro;

  /// No description provided for @ideVisDensityCompact.
  ///
  /// In zh, this message translates to:
  /// **'紧凑块'**
  String get ideVisDensityCompact;

  /// No description provided for @ideVisDensityStandard.
  ///
  /// In zh, this message translates to:
  /// **'标准'**
  String get ideVisDensityStandard;

  /// No description provided for @ideVisDensityDetail.
  ///
  /// In zh, this message translates to:
  /// **'详情卡'**
  String get ideVisDensityDetail;

  /// No description provided for @ideVisTreeStats.
  ///
  /// In zh, this message translates to:
  /// **'{nodes} 节点 · {edges} 因果边 · 缩放 {zoom}%'**
  String ideVisTreeStats(int nodes, int edges, int zoom);

  /// No description provided for @ideVisNodeTimeRange.
  ///
  /// In zh, this message translates to:
  /// **'触发时间窗口'**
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
  /// **'按乐观假设不可达'**
  String get ideVisNodeUnreachable;

  /// No description provided for @ideVisNodeDefaultBranch.
  ///
  /// In zh, this message translates to:
  /// **'默认'**
  String get ideVisNodeDefaultBranch;

  /// No description provided for @ideVisSelectNodePrompt.
  ///
  /// In zh, this message translates to:
  /// **'点击画布中的任意节点查看详情与源码位置'**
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
  /// **'势力与地点'**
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
  /// **'聚焦：{name}（{count} 条一跳邻接）'**
  String ideVisRelFocusHint(String name, int count);

  /// No description provided for @ideVisRelClearFocus.
  ///
  /// In zh, this message translates to:
  /// **'取消聚焦'**
  String get ideVisRelClearFocus;

  /// No description provided for @ideVisRelNeighborsTitle.
  ///
  /// In zh, this message translates to:
  /// **'关联边清单'**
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
  /// **'组级基本信息（全分期继承基线）'**
  String get ideVisCharGroupBasicTitle;

  /// No description provided for @ideVisCharVersionsTitle.
  ///
  /// In zh, this message translates to:
  /// **'角色版本'**
  String get ideVisCharVersionsTitle;

  /// No description provided for @ideVisCharTimelineTitle.
  ///
  /// In zh, this message translates to:
  /// **'分期档案时间轴'**
  String get ideVisCharTimelineTitle;

  /// No description provided for @ideVisCharDefaultBadge.
  ///
  /// In zh, this message translates to:
  /// **'默认分期'**
  String get ideVisCharDefaultBadge;

  /// No description provided for @ideVisCharOverrideBadge.
  ///
  /// In zh, this message translates to:
  /// **'分期覆写'**
  String get ideVisCharOverrideBadge;

  /// No description provided for @ideVisCharConditionLabel.
  ///
  /// In zh, this message translates to:
  /// **'适用条件'**
  String get ideVisCharConditionLabel;

  /// No description provided for @ideVisCharEffectiveFieldsTitle.
  ///
  /// In zh, this message translates to:
  /// **'合并后有效档案字段'**
  String get ideVisCharEffectiveFieldsTitle;

  /// No description provided for @ideVisCharDeltaTitle.
  ///
  /// In zh, this message translates to:
  /// **'相对前期增量变化'**
  String get ideVisCharDeltaTitle;

  /// No description provided for @ideVisCharDeltaEmpty.
  ///
  /// In zh, this message translates to:
  /// **'相对前期无字段变化'**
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
  /// **'能力继承清单'**
  String get ideVisCharAbilitiesTitle;

  /// No description provided for @ideVisCharImpressionTitle.
  ///
  /// In zh, this message translates to:
  /// **'角色印象锚点'**
  String get ideVisCharImpressionTitle;

  /// No description provided for @ideVisWhatIfControlTitle.
  ///
  /// In zh, this message translates to:
  /// **'推演参数配置'**
  String get ideVisWhatIfControlTitle;

  /// No description provided for @ideVisWhatIfWorldline.
  ///
  /// In zh, this message translates to:
  /// **'世界线'**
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
  /// **'指定分支覆写'**
  String get ideVisWhatIfBranches;

  /// No description provided for @ideVisWhatIfBranchAdd.
  ///
  /// In zh, this message translates to:
  /// **'添加分支覆写'**
  String get ideVisWhatIfBranchAdd;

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
  /// **'重置参数'**
  String get ideVisWhatIfReset;

  /// No description provided for @ideVisWhatIfAxisEnd.
  ///
  /// In zh, this message translates to:
  /// **'时间轴封卷终点：{end}'**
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
  /// **'停滞串 {count}'**
  String ideVisWhatIfStatStopped(int count);

  /// No description provided for @ideVisWhatIfStatChars.
  ///
  /// In zh, this message translates to:
  /// **'受影响角色 {count}'**
  String ideVisWhatIfStatChars(int count);

  /// No description provided for @ideVisWhatIfNoDiff.
  ///
  /// In zh, this message translates to:
  /// **'当前推演与默认时间轴完全一致，请尝试排除事件、改选分支或停用角色组后再次运行。'**
  String get ideVisWhatIfNoDiff;

  /// No description provided for @ideVisWhatIfSectionRemoved.
  ///
  /// In zh, this message translates to:
  /// **'默认发生 · 推演未发生'**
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
  /// **'推演异常诊断'**
  String get ideVisWhatIfSectionAnomalies;

  /// No description provided for @ideVisCtxControlTitle.
  ///
  /// In zh, this message translates to:
  /// **'路由模拟参数'**
  String get ideVisCtxControlTitle;

  /// No description provided for @ideVisCtxTimeAnchor.
  ///
  /// In zh, this message translates to:
  /// **'时间锚点（留空取默认）'**
  String get ideVisCtxTimeAnchor;

  /// No description provided for @ideVisCtxTimeHint.
  ///
  /// In zh, this message translates to:
  /// **'例如：汉末0184年02月01日'**
  String get ideVisCtxTimeHint;

  /// No description provided for @ideVisCtxLocation.
  ///
  /// In zh, this message translates to:
  /// **'当前地标'**
  String get ideVisCtxLocation;

  /// No description provided for @ideVisCtxLocationAuto.
  ///
  /// In zh, this message translates to:
  /// **'自动（默认开局地点）'**
  String get ideVisCtxLocationAuto;

  /// No description provided for @ideVisCtxPresentGroups.
  ///
  /// In zh, this message translates to:
  /// **'在场角色组'**
  String get ideVisCtxPresentGroups;

  /// No description provided for @ideVisCtxInputLabel.
  ///
  /// In zh, this message translates to:
  /// **'模拟玩家输入文本'**
  String get ideVisCtxInputLabel;

  /// No description provided for @ideVisCtxInputHint.
  ///
  /// In zh, this message translates to:
  /// **'输入一段对话或行动以触发关键词与实体提及路由…'**
  String get ideVisCtxInputHint;

  /// No description provided for @ideVisCtxBookkeeping.
  ///
  /// In zh, this message translates to:
  /// **'叠加后台记账指令块'**
  String get ideVisCtxBookkeeping;

  /// No description provided for @ideVisCtxRun.
  ///
  /// In zh, this message translates to:
  /// **'实时路由预览'**
  String get ideVisCtxRun;

  /// No description provided for @ideVisCtxTotalChars.
  ///
  /// In zh, this message translates to:
  /// **'总渲染字符：{count}'**
  String ideVisCtxTotalChars(int count);

  /// No description provided for @ideVisCtxSectionsTitle.
  ///
  /// In zh, this message translates to:
  /// **'各 <标签> 块字符占比'**
  String get ideVisCtxSectionsTitle;

  /// No description provided for @ideVisCtxHitsTitle.
  ///
  /// In zh, this message translates to:
  /// **'命中事件、角色与条目明细'**
  String get ideVisCtxHitsTitle;

  /// No description provided for @ideVisCtxHitExperienced.
  ///
  /// In zh, this message translates to:
  /// **'已发生经历'**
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
  /// **'完整渲染上下文正文'**
  String get ideVisCtxRenderedTitle;

  /// No description provided for @ideVisCtxCopy.
  ///
  /// In zh, this message translates to:
  /// **'复制正文'**
  String get ideVisCtxCopy;

  /// No description provided for @ideVisCtxCopiedToast.
  ///
  /// In zh, this message translates to:
  /// **'已复制完整渲染上下文至剪贴板'**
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
  /// **'停靠至右侧栏'**
  String get ideTerminalDockToRight;

  /// No description provided for @ideTerminalDockToBottom.
  ///
  /// In zh, this message translates to:
  /// **'停靠至底区'**
  String get ideTerminalDockToBottom;

  /// No description provided for @ideTerminalEmpty.
  ///
  /// In zh, this message translates to:
  /// **'尚未启动内置终端，点击「新建终端」在项目根目录开启 Shell 会话。'**
  String get ideTerminalEmpty;

  /// No description provided for @ideTerminalRunning.
  ///
  /// In zh, this message translates to:
  /// **'运行中'**
  String get ideTerminalRunning;

  /// No description provided for @ideTerminalExited.
  ///
  /// In zh, this message translates to:
  /// **'已退出（{code}）'**
  String ideTerminalExited(int code);

  /// No description provided for @ideTerminalSessionTitle.
  ///
  /// In zh, this message translates to:
  /// **'终端 {index}'**
  String ideTerminalSessionTitle(int index);

  /// No description provided for @ideTerminalSentDiagToast.
  ///
  /// In zh, this message translates to:
  /// **'已将诊断发送至内置终端：{rule}'**
  String ideTerminalSentDiagToast(String rule);

  /// No description provided for @idePlayHotReload.
  ///
  /// In zh, this message translates to:
  /// **'热重载最新世界书'**
  String get idePlayHotReload;

  /// No description provided for @idePlayReloadedToast.
  ///
  /// In zh, this message translates to:
  /// **'已热重载最新磁盘世界书（{count} 份文件）'**
  String idePlayReloadedToast(int count);

  /// No description provided for @idePlayBackToSource.
  ///
  /// In zh, this message translates to:
  /// **'返回源码编辑'**
  String get idePlayBackToSource;

  /// No description provided for @idePlayLocalBanner.
  ///
  /// In zh, this message translates to:
  /// **'本地项目隔离试玩 · 存档存于应用数据目录，不污染本地世界书'**
  String get idePlayLocalBanner;

  /// No description provided for @ideWriteLocalBanner.
  ///
  /// In zh, this message translates to:
  /// **'直连本地项目 小说/ 目录 · 与 世界书/ 严格隔离'**
  String get ideWriteLocalBanner;

  /// No description provided for @ideLocalModePreparing.
  ///
  /// In zh, this message translates to:
  /// **'正在加载本地项目三态工作区…'**
  String get ideLocalModePreparing;

  /// No description provided for @ideCmdOpenWorldTree.
  ///
  /// In zh, this message translates to:
  /// **'打开可视化：世界主树全景'**
  String get ideCmdOpenWorldTree;

  /// No description provided for @ideCmdOpenRelationGraph.
  ///
  /// In zh, this message translates to:
  /// **'打开可视化：关系图画布'**
  String get ideCmdOpenRelationGraph;

  /// No description provided for @ideCmdOpenCharacterProfiles.
  ///
  /// In zh, this message translates to:
  /// **'打开可视化：角色分期档案'**
  String get ideCmdOpenCharacterProfiles;

  /// No description provided for @ideCmdOpenWhatIf.
  ///
  /// In zh, this message translates to:
  /// **'打开可视化：What-If 多世界线推演'**
  String get ideCmdOpenWhatIf;

  /// No description provided for @ideCmdOpenContextPreview.
  ///
  /// In zh, this message translates to:
  /// **'打开可视化：动态上下文路由预览'**
  String get ideCmdOpenContextPreview;

  /// No description provided for @ideCmdNewTerminal.
  ///
  /// In zh, this message translates to:
  /// **'终端：新建内置终端会话'**
  String get ideCmdNewTerminal;

  /// No description provided for @ideCmdToggleTerminalDock.
  ///
  /// In zh, this message translates to:
  /// **'终端：切换底区 / 右区停靠'**
  String get ideCmdToggleTerminalDock;

  /// No description provided for @ideCmdSwitchPlay.
  ///
  /// In zh, this message translates to:
  /// **'切换模式：桌面试玩态'**
  String get ideCmdSwitchPlay;

  /// No description provided for @ideCmdSwitchWrite.
  ///
  /// In zh, this message translates to:
  /// **'切换模式：NovelWriter 写作态'**
  String get ideCmdSwitchWrite;

  /// No description provided for @ideCmdHotReloadWorldbook.
  ///
  /// In zh, this message translates to:
  /// **'游玩：热重载最新世界书'**
  String get ideCmdHotReloadWorldbook;

  /// No description provided for @ideWelcomeTopSubtitle.
  ///
  /// In zh, this message translates to:
  /// **'世界树创作与运行工作台'**
  String get ideWelcomeTopSubtitle;

  /// No description provided for @ideWelcomeStartTitle.
  ///
  /// In zh, this message translates to:
  /// **'开始'**
  String get ideWelcomeStartTitle;

  /// No description provided for @ideWelcomeStartLead.
  ///
  /// In zh, this message translates to:
  /// **'打开本地目录与 Git、CLI、AI Agent 实时互通，或一键创建热生长世界。'**
  String get ideWelcomeStartLead;

  /// No description provided for @ideWelcomeActionOpenLocalTitle.
  ///
  /// In zh, this message translates to:
  /// **'打开本地项目文件夹'**
  String get ideWelcomeActionOpenLocalTitle;

  /// No description provided for @ideWelcomeActionOpenLocalDesc.
  ///
  /// In zh, this message translates to:
  /// **'直接读写磁盘目录，与 ygg CLI、Git 及外部 AI Agent 实时协同'**
  String get ideWelcomeActionOpenLocalDesc;

  /// No description provided for @ideWelcomeActionNewLocalTitle.
  ///
  /// In zh, this message translates to:
  /// **'新建本地世界书项目'**
  String get ideWelcomeActionNewLocalTitle;

  /// No description provided for @ideWelcomeActionNewLocalDesc.
  ///
  /// In zh, this message translates to:
  /// **'在指定空文件夹生成 0 错误规范骨架并直入工作台'**
  String get ideWelcomeActionNewLocalDesc;

  /// No description provided for @ideWelcomeActionImportTitle.
  ///
  /// In zh, this message translates to:
  /// **'导入角色卡或世界包'**
  String get ideWelcomeActionImportTitle;

  /// No description provided for @ideWelcomeActionImportDesc.
  ///
  /// In zh, this message translates to:
  /// **'支持 .png / .json 角色卡与 .zip 完整世界包，导入后直入工作台'**
  String get ideWelcomeActionImportDesc;

  /// No description provided for @ideWelcomeActionHotGrowthTitle.
  ///
  /// In zh, this message translates to:
  /// **'一句开世界（热生长）'**
  String get ideWelcomeActionHotGrowthTitle;

  /// No description provided for @ideWelcomeActionHotGrowthDesc.
  ///
  /// In zh, this message translates to:
  /// **'零预设一句话创建应用内世界，创建后直接进入游玩态'**
  String get ideWelcomeActionHotGrowthDesc;

  /// No description provided for @ideWelcomeProjectsTitle.
  ///
  /// In zh, this message translates to:
  /// **'项目与世界'**
  String get ideWelcomeProjectsTitle;

  /// No description provided for @ideWelcomeSectionRecentLocal.
  ///
  /// In zh, this message translates to:
  /// **'最近本地项目'**
  String get ideWelcomeSectionRecentLocal;

  /// No description provided for @ideWelcomeSectionAppWorlds.
  ///
  /// In zh, this message translates to:
  /// **'应用内世界与体验项目'**
  String get ideWelcomeSectionAppWorlds;

  /// No description provided for @ideWelcomeTagLocalDir.
  ///
  /// In zh, this message translates to:
  /// **'本地目录'**
  String get ideWelcomeTagLocalDir;

  /// No description provided for @ideWelcomeTagBundled.
  ///
  /// In zh, this message translates to:
  /// **'内置体验'**
  String get ideWelcomeTagBundled;

  /// No description provided for @ideWelcomeTagAppWorld.
  ///
  /// In zh, this message translates to:
  /// **'应用内世界'**
  String get ideWelcomeTagAppWorld;

  /// No description provided for @ideWelcomeEmptyLocal.
  ///
  /// In zh, this message translates to:
  /// **'尚未打开本地项目目录，可从左侧打开或新建项目。'**
  String get ideWelcomeEmptyLocal;

  /// No description provided for @ideWelcomeOpenInWorkbench.
  ///
  /// In zh, this message translates to:
  /// **'进入工作台'**
  String get ideWelcomeOpenInWorkbench;

  /// No description provided for @ideBackToWelcome.
  ///
  /// In zh, this message translates to:
  /// **'返回欢迎页'**
  String get ideBackToWelcome;

  /// No description provided for @ideSwitchProjectTooltip.
  ///
  /// In zh, this message translates to:
  /// **'切换项目或返回欢迎页'**
  String get ideSwitchProjectTooltip;

  /// No description provided for @ideSwitchProjectRecentHeader.
  ///
  /// In zh, this message translates to:
  /// **'最近本地项目'**
  String get ideSwitchProjectRecentHeader;

  /// No description provided for @ideSwitchProjectWorldsHeader.
  ///
  /// In zh, this message translates to:
  /// **'应用内世界'**
  String get ideSwitchProjectWorldsHeader;

  /// No description provided for @ideSwitchProjectOpenFolder.
  ///
  /// In zh, this message translates to:
  /// **'打开本地项目文件夹…'**
  String get ideSwitchProjectOpenFolder;

  /// No description provided for @ideRailExplorer.
  ///
  /// In zh, this message translates to:
  /// **'资源管理器'**
  String get ideRailExplorer;

  /// No description provided for @ideRailTerminal.
  ///
  /// In zh, this message translates to:
  /// **'内置终端'**
  String get ideRailTerminal;

  /// No description provided for @ideSplitRightTooltip.
  ///
  /// In zh, this message translates to:
  /// **'在右侧分屏固定或关闭可视化视图'**
  String get ideSplitRightTooltip;

  /// No description provided for @ideSplitRightLabel.
  ///
  /// In zh, this message translates to:
  /// **'右侧分屏'**
  String get ideSplitRightLabel;

  /// No description provided for @ideCloseRightSplit.
  ///
  /// In zh, this message translates to:
  /// **'关闭右侧分屏'**
  String get ideCloseRightSplit;

  /// No description provided for @idePlayHotReloadShort.
  ///
  /// In zh, this message translates to:
  /// **'热重载世界书'**
  String get idePlayHotReloadShort;

  /// No description provided for @idePlayLocalTooltip.
  ///
  /// In zh, this message translates to:
  /// **'本地项目隔离试玩 · 存档存于应用数据目录，不污染本地世界书'**
  String get idePlayLocalTooltip;

  /// No description provided for @ideVisRelDenseLabelsHint.
  ///
  /// In zh, this message translates to:
  /// **'邻接边较多，放大至 115% 或悬停右侧清单查看边标签'**
  String get ideVisRelDenseLabelsHint;

  /// No description provided for @ideNovelExportShort.
  ///
  /// In zh, this message translates to:
  /// **'导出成书'**
  String get ideNovelExportShort;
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
