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
