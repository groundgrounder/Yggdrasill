import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme/ygg_tokens.dart';

/// 轻量原生窗口通信通道（零第三方 C++ 插件依赖）：
/// 与 macOS `MainFlutterWindow.swift` 注册的 `yggdrasill/window` 通道对接，
/// 仅处理标题栏空白区左键拖拽移窗与双击缩放窗口。
abstract final class YggWindowChannel {
  static const MethodChannel _channel = MethodChannel('yggdrasill/window');

  static Future<void> startDragging() async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.macOS) return;
    try {
      await _channel.invokeMethod<void>('startDragging');
    } catch (_) {
      // Widget 测试或无原生宿主时静默忽略
    }
  }

  static Future<void> toggleMaximize() async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.macOS) return;
    try {
      await _channel.invokeMethod<void>('toggleMaximize');
    } catch (_) {
      // Widget 测试或无原生宿主时静默忽略
    }
  }
}

/// 当前构建上下文是否为桌面平台（macOS / Windows / Linux），与 `DesktopTitleBar` 平台判定同源。
bool isDesktopTargetPlatform(BuildContext context) {
  final platform = Theme.of(context).platform;
  return platform == TargetPlatform.macOS ||
      platform == TargetPlatform.windows ||
      platform == TargetPlatform.linux;
}

/// 共享桌面一体式顶栏容器（42px 高）：
/// - macOS 自动预留左侧 78px 交通灯安全区；
/// - 空白区域支持左键拖拽移窗与双击缩放窗口；
/// - 统一复用于桌面欢迎页、主工作台、设置页与引擎诊断页，彻底消除系统黑条割裂。
class DesktopTitleBar extends StatelessWidget {
  const DesktopTitleBar({
    super.key,
    this.barKey,
    this.leading,
    this.center,
    this.trailing,
    this.height = 42,
    this.isMacOsOverride,
  });

  final Key? barKey;
  final Widget? leading;
  final Widget? center;
  final Widget? trailing;
  final double height;
  final bool? isMacOsOverride;

  bool _isMac(BuildContext context) {
    if (isMacOsOverride != null) return isMacOsOverride!;
    return Theme.of(context).platform == TargetPlatform.macOS;
  }

  Widget _buildDragSpacer({Key? dragKey}) {
    return GestureDetector(
      key: dragKey,
      behavior: HitTestBehavior.translucent,
      onPanStart: (_) => YggWindowChannel.startDragging(),
      onDoubleTap: () => YggWindowChannel.toggleMaximize(),
      child: const SizedBox.expand(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final isMac = _isMac(context);
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final bottomBorderColor = tokens.isGallery
        ? tokens.borderSubtle
        : (isDark
              ? Color.lerp(tokens.canvas, tokens.surfaceElevated, 0.45)!
              : tokens.borderSubtle);

    return Container(
      key: barKey,
      height: height,
      decoration: BoxDecoration(
        color: tokens.surfaceElevated,
        border: Border(bottom: BorderSide(color: bottomBorderColor)),
      ),
      child: Stack(
        fit: StackFit.expand,
        children: <Widget>[
          // 底层整条空白区承接拖拽与双击缩放；上层交互按钮自然拦截点击事件
          _buildDragSpacer(dragKey: const Key('desktop-titlebar-drag-area')),
          Padding(
            padding: EdgeInsets.only(left: isMac ? 78 : 12, right: 10),
            child: Row(
              children: <Widget>[
                ?leading,
                Expanded(
                  child: Center(
                    child: center ?? const SizedBox.shrink(),
                  ),
                ),
                ?trailing,
              ],
            ),
          ),
        ],
      ),
    );
  }
}
