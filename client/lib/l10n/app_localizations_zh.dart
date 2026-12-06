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
}
