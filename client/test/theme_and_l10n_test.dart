import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/app.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/theme/ygg_tokens.dart';

class _FakeGateway implements YggEngineGateway {
  _FakeGateway({this.failEngineInfo = false, this.failSelfCheck = false});

  final bool failEngineInfo;
  final bool failSelfCheck;

  @override
  Future<EngineInfo> getEngineInfo() async {
    if (failEngineInfo) {
      throw StateError('模拟 QuickJS 初始化失败');
    }
    return EngineInfo(
      engineVersion: '0.8.1',
      bundleSha256:
          'a3f2ee79c146d208d1faaa2730156ffea5b7d781cfa2a01e91aa480e2e89dd51',
      bundleBytes: BigInt.from(781210),
      quickjsReady: true,
    );
  }

  @override
  Future<String> playInitSandbox(String optionsJson) async {
    if (failSelfCheck) {
      throw StateError('模拟沙盒初始化异常');
    }
    return jsonEncode(<String, Object?>{
      'ok': true,
      'files': <String, String>{
        '世界书/设定/纪年.yaml': '前缀: 纪元\n年位数: 4\n月数: 12\n每月天数: 30\n',
        '世界书/世界概况/世界背景.txt': '背景概况: 雾中灯塔。\n',
      },
      'session': <String, Object?>{'currentFloor': 0, 'title': '雾中灯塔'},
      'state': <String, Object?>{
        '世界': <String, Object?>{'当前时间': '纪元0001年01月01日'},
      },
    });
  }

  @override
  Future<String> playBuildContext(String payloadJson) async {
    return jsonEncode(<String, Object?>{
      'rendered': '<协议>\n# 扮演准则\n</协议>\n\n<世界状态>\n当前时间: 纪元0001年01月01日\n</世界状态>',
    });
  }

  @override
  Future<String> checkWorldbook(String filesJson) async {
    return jsonEncode(<String, Object?>{
      'errors': const <Object>[],
      'hints': const <Object>[],
      'summary': <String, int>{'错误': 0, '提示': 0, '文件': 2},
    });
  }

  @override
  Future<String> compileAndRoute({
    required String filesJson,
    required String stateJson,
    required String inputText,
    required String optionsJson,
  }) async => '{}';

  @override
  Future<String> playInitCard({
    required String filesJson,
    required String optionsJson,
  }) async => '{}';

  @override
  Future<String> playBuildBookkeeperPrompt(String payloadJson) async => '{}';

  @override
  Future<String> playCommitTurn(String payloadJson) async => '{}';

  @override
  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request) =>
      const Stream<LlmStreamEvent>.empty();

  @override
  Future<bool> llmCancelStream(String requestId) async => false;
}

void main() {
  group('Editorial Design System tokens', () {
    test('Paper Light avoids harsh white and default M3 purple', () {
      final theme = YggTheme.light();
      final tokens = theme.extension<YggThemeTokens>()!;

      expect(tokens.canvas, const Color(0xFFF7F4EE));
      expect(tokens.canvas, isNot(const Color(0xFFFFFFFF)));
      expect(tokens.surface, const Color(0xFFFCFBF8));
      expect(tokens.surfaceSubtle, const Color(0xFFEFECE4));
      expect(tokens.canvas, isNot(tokens.surface));
      expect(tokens.surface, isNot(tokens.surfaceSubtle));

      // 主色为深林绿，非默认 Material 3 紫灰 (#6750A4)
      expect(tokens.accentForest, const Color(0xFF2F5D4B));
      expect(theme.colorScheme.primary, tokens.accentForest);
      expect(theme.colorScheme.primary, isNot(const Color(0xFF6750A4)));
      expect(tokens.accentAmber, const Color(0xFFB07B32));

      // 平面细线层级，禁用厚重阴影与 M3 紫灰 surfaceTint
      expect(theme.colorScheme.surfaceTint, Colors.transparent);
      expect(theme.cardTheme.elevation, 0);
      expect(theme.appBarTheme.elevation, 0);
      expect(tokens.borderWidth, 1.0);
    });

    test('Charcoal Dark avoids pure black and cheap blue-gray', () {
      final theme = YggTheme.dark();
      final tokens = theme.extension<YggThemeTokens>()!;

      expect(tokens.canvas, const Color(0xFF171614));
      expect(tokens.canvas, isNot(const Color(0xFF000000)));
      // 暖炭底色 R >= B，杜绝冷蓝灰
      expect(
        (tokens.canvas.r * 255).round(),
        greaterThanOrEqualTo((tokens.canvas.b * 255).round()),
      );
      expect(tokens.surface, const Color(0xFF1F1E1B));
      expect(tokens.surfaceSubtle, const Color(0xFF282622));
      expect(tokens.inkPrimary, const Color(0xFFEDEAE2));
      expect(tokens.accentForest, const Color(0xFF6EA48C));
      expect(tokens.accentAmber, const Color(0xFFD6A45A));
    });

    test('Reading typography enforces comfortable line height and clamped scale', () {
      const reading = YggReadingTypography();
      expect(reading.lineHeight, 1.75);
      expect(reading.maxLineWidth, 680.0);

      final normal = reading.bodyStyle(YggThemeTokens.paperLight.inkPrimary);
      final clampedHigh = reading.bodyStyle(
        YggThemeTokens.paperLight.inkPrimary,
        scale: 3.0,
      );
      expect(normal.fontSize, 16.0);
      expect(normal.height, 1.75);
      expect(clampedHigh.fontSize, closeTo(16.0 * reading.maxTextScale, 0.01));
    });
  });

  group('Chinese l10n & BootstrapPage interactions', () {
    testWidgets('renders Chinese ARB copy, toggles theme, and completes self-check', (
      WidgetTester tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(1200, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      await tester.pumpWidget(YggdrasillApp(gateway: _FakeGateway()));
      await tester.pumpAndSettle();

      // 验证中文 ARB 渲染与引擎信息加载
      expect(find.text('Yggdrasill · 世界树'), findsOneWidget);
      expect(find.text('内核与运行时状态'), findsOneWidget);
      expect(find.text('QuickJS 已就绪'), findsOneWidget);
      expect(find.text('v0.8.1'), findsOneWidget);
      expect(find.text('尚未运行端到端自检'), findsOneWidget);

      // 亮色画布底色应为暖米纸
      final lightScaffold = tester.widget<Scaffold>(find.byType(Scaffold));
      expect(lightScaffold.backgroundColor, YggThemeTokens.paperLight.canvas);

      // 点击切换至深炭暗色
      await tester.tap(find.byKey(const Key('theme-toggle-button')));
      await tester.pumpAndSettle();

      final darkScaffold = tester.widget<Scaffold>(find.byType(Scaffold));
      expect(darkScaffold.backgroundColor, YggThemeTokens.charcoalDark.canvas);
      expect(find.text('暖纸亮色'), findsOneWidget);

      // 运行一键自检
      await tester.tap(find.byKey(const Key('run-self-check-button')));
      await tester.pumpAndSettle();

      expect(find.text('链路自检全部通过'), findsOneWidget);
      expect(find.text('1. 沙盒世界开局'), findsOneWidget);
      expect(find.text('2. 上下文确定性构建'), findsOneWidget);
      expect(find.text('3. 世界书规范检查'), findsOneWidget);
      expect(find.textContaining('0 错误'), findsOneWidget);
    });

    testWidgets('displays clean error states when engine or self-check fails', (
      WidgetTester tester,
    ) async {
      await tester.pumpWidget(
        YggdrasillApp(
          gateway: _FakeGateway(failEngineInfo: true, failSelfCheck: true),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('内核加载异常'), findsWidgets);
      expect(find.text('重新读取状态'), findsOneWidget);

      await tester.tap(find.byKey(const Key('run-self-check-button')));
      await tester.pumpAndSettle();

      expect(find.text('自检执行未通过'), findsOneWidget);
      expect(find.textContaining('模拟沙盒初始化异常'), findsOneWidget);
    });
  });
}
