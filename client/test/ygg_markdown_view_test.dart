import 'dart:convert';

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/app.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/agent/agent_assistant_panel.dart';
import 'package:yggdrasill_client/features/play/play_page.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/theme/ygg_icons.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/theme/ygg_tokens.dart';
import 'package:yggdrasill_client/widgets/ygg_markdown_view.dart';

import 'ide_gateway_stub_mixin.dart';

class _MarkdownTestGateway
    with IdeGatewayStubMixin
    implements YggEngineGateway {
  _MarkdownTestGateway({required this.longNarration});

  final String longNarration;

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, Object?>{
    'meta': <String, Object?>{
      'id': worldId,
      'title': '雾港测试',
      'subtitle': '',
      'source_type': 'sandbox',
      'created_at': '2026-12-26T00:00:00Z',
      'updated_at': '2026-12-26T00:00:00Z',
      'active_save_id': 'main',
      'current_floor': 0,
      'current_time': '纪元0001年01月01日',
      'current_location': '灯塔',
      'pending_growth_count': 0,
      'has_origin_card': false,
      'novel_chapter_count': 0,
    },
    'save': <String, Object?>{
      'save_id': 'main',
      'name': '默认存档',
      'session': <String, Object?>{'currentFloor': 0},
      'state': <String, Object?>{},
      'floors': <Object?>[
        <String, Object?>{
          'floor': 0,
          'timestamp': '2026-12-26T00:00:00Z',
          'input': '',
          'narration': longNarration,
          'chat_lines': <Object?>[],
          'growth_inbox': <Object?>[],
          'warnings': <Object?>[],
        },
      ],
      'chat_lines': <Object?>[],
      'growth_inbox': <Object?>[],
      'updated_at': '2026-12-26T00:00:00Z',
    },
    'saves': <Object?>[],
  });

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Widget _wrapApp(Widget child) {
  return MaterialApp(
    theme: YggTheme.light(),
    darkTheme: YggTheme.dark(),
    localizationsDelegates: const <LocalizationsDelegate<dynamic>>[
      AppLocalizations.delegate,
      GlobalMaterialLocalizations.delegate,
      GlobalWidgetsLocalizations.delegate,
      GlobalCupertinoLocalizations.delegate,
    ],
    supportedLocales: AppLocalizations.supportedLocales,
    locale: const Locale('zh'),
    home: Scaffold(body: child),
  );
}

List<({TextSpan span, TextStyle? effectiveStyle})> _collectSpans(
  InlineSpan root, [
  TextStyle? parentStyle,
]) {
  final out = <({TextSpan span, TextStyle? effectiveStyle})>[];
  void visit(InlineSpan span, TextStyle? inherited) {
    if (span is TextSpan) {
      final merged = inherited == null
          ? span.style
          : (span.style == null ? inherited : inherited.merge(span.style));
      out.add((span: span, effectiveStyle: merged));
      final children = span.children;
      if (children != null) {
        for (final child in children) {
          visit(child, merged);
        }
      }
    }
  }

  visit(root, parentStyle);
  return out;
}

({TextSpan span, TextStyle? effectiveStyle})? _findSpanWithText(
  WidgetTester tester,
  String target,
) {
  for (final widget in tester.widgetList<Text>(find.byType(Text))) {
    final span = widget.textSpan;
    if (span == null) continue;
    for (final entry in _collectSpans(span, widget.style)) {
      final s = entry.span;
      if (s.text == target ||
          (s.children == null && s.toPlainText() == target)) {
        return entry;
      }
    }
  }
  return null;
}

void main() {
  group('normalizeSafeWorkspacePath', () {
    test('允许安全相对路径并拒绝外链与越界路径', () {
      expect(
        normalizeSafeWorkspacePath('世界书/角色/刘备/基本.txt'),
        '世界书/角色/刘备/基本.txt',
      );
      expect(normalizeSafeWorkspacePath('./小说/正文/001.md'), '小说/正文/001.md');
      expect(normalizeSafeWorkspacePath('../越界.txt'), isNull);
      expect(normalizeSafeWorkspacePath('世界书/../../越界.txt'), isNull);
      expect(normalizeSafeWorkspacePath('/etc/passwd'), isNull);
      expect(normalizeSafeWorkspacePath('https://example.com'), isNull);
      expect(normalizeSafeWorkspacePath('http://example.com/a'), isNull);
      expect(normalizeSafeWorkspacePath('mailto:test@example.com'), isNull);
      expect(normalizeSafeWorkspacePath('%2e%2e/secret.txt'), isNull);
    });
  });

  group('YggMarkdownView', () {
    testWidgets('agent 模式渲染完整常用语法、保护标识符下划线并支持代码块复制', (
      WidgetTester tester,
    ) async {
      String? clipboardText;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (MethodCall call) async {
          if (call.method == 'Clipboard.setData') {
            final args = call.arguments as Map<dynamic, dynamic>;
            clipboardText = args['text'] as String?;
          }
          return null;
        },
      );
      addTearDown(() {
        tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          SystemChannels.platform,
          null,
        );
      });

      const sample = '''
# 一级标题

## 二级标题

正文包含 ***粗斜体***、**加粗**、*斜体*、~~删除线~~、`行内代码` 以及 cli_agents_json 和 ygg_map_tree 与 _真实斜体_。

- 第一项
  - 子项
1. 有序一

> 引用第一行
> 引用第二行

| 名称 | 说明 |
| --- | --- |
| 涿县 | **起点**地点 |

---

```yaml
name: 刘备
role: 主角
```
''';

      await tester.pumpWidget(
        _wrapApp(
          const SelectionArea(
            child: SingleChildScrollView(
              child: YggMarkdownView(text: sample, mode: YggMarkdownMode.agent),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 原生 Text.rich 兼容 SelectionArea 与 find.text
      expect(find.byType(SelectableText), findsNothing);
      expect(find.text('一级标题'), findsOneWidget);
      expect(find.text('二级标题'), findsOneWidget);
      expect(find.text('第一项'), findsOneWidget);
      expect(find.text('子项'), findsOneWidget);
      expect(find.text('有序一'), findsOneWidget);
      expect(find.text('引用第一行\n引用第二行'), findsOneWidget);
      expect(find.byType(Table), findsOneWidget);
      expect(find.byType(Divider), findsOneWidget);
      expect(find.text('yaml'), findsOneWidget);
      expect(find.textContaining('name: 刘备'), findsOneWidget);

      // 行内样式与下划线标识符保护
      final boldItalicSpan = _findSpanWithText(tester, '粗斜体');
      expect(boldItalicSpan?.effectiveStyle?.fontWeight, FontWeight.w600);
      expect(boldItalicSpan?.effectiveStyle?.fontStyle, FontStyle.italic);

      final boldSpan = _findSpanWithText(tester, '加粗');
      expect(boldSpan?.effectiveStyle?.fontWeight, FontWeight.w600);

      final italicSpan = _findSpanWithText(tester, '斜体');
      expect(italicSpan?.effectiveStyle?.fontStyle, FontStyle.italic);

      final strikeSpan = _findSpanWithText(tester, '删除线');
      expect(
        strikeSpan?.effectiveStyle?.decoration,
        TextDecoration.lineThrough,
      );

      final codeSpan = _findSpanWithText(tester, '行内代码');
      expect(
        codeSpan?.effectiveStyle?.backgroundColor,
        YggThemeTokens.galleryLight.tagBackground,
      );
      expect(
        codeSpan?.effectiveStyle?.backgroundColor,
        isNot(YggThemeTokens.galleryLight.surfaceSubtle),
      );
      expect(
        codeSpan?.effectiveStyle?.backgroundColor?.a,
        allOf(greaterThan(0), lessThan(1)),
      );

      final realItalicSpan = _findSpanWithText(tester, '真实斜体');
      expect(realItalicSpan?.effectiveStyle?.fontStyle, FontStyle.italic);

      // cli_agents_json 与 ygg_map_tree 完整保留且不被拆成斜体
      final plainTexts = tester
          .widgetList<Text>(find.byType(Text))
          .map((Text w) => w.textSpan?.toPlainText() ?? w.data ?? '')
          .join('\n');
      expect(plainTexts, contains('cli_agents_json'));
      expect(plainTexts, contains('ygg_map_tree'));
      expect(_findSpanWithText(tester, 'agents'), isNull);
      expect(_findSpanWithText(tester, 'map'), isNull);

      // 复制按钮写入剪贴板并切换为已复制图标
      expect(find.byIcon(YggIcons.copy), findsOneWidget);
      await tester.tap(find.byIcon(YggIcons.copy));
      await tester.pump();
      expect(clipboardText, 'name: 刘备\nrole: 主角');
      expect(find.byIcon(YggIcons.check), findsOneWidget);
      // 等待恢复计时器结束，避免挂起 timer 断言。
      await tester.pump(const Duration(milliseconds: 1700));
      expect(find.byIcon(YggIcons.copy), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('流式未闭合围栏与未闭合行内标记平滑渲染零异常', (WidgetTester tester) async {
      const streaming = '先看 **半截加粗 与 `未闭合代码\n\n```yaml\nkey: val';
      await tester.pumpWidget(
        _wrapApp(
          const SingleChildScrollView(
            child: YggMarkdownView(
              text: streaming,
              mode: YggMarkdownMode.agent,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('**半截加粗'), findsOneWidget);
      expect(find.textContaining('`未闭合代码'), findsOneWidget);
      expect(find.text('yaml'), findsOneWidget);
      expect(find.text('key: val'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('安全相对路径可点击回调，越界与外链不触发，重建与销毁无泄漏', (WidgetTester tester) async {
      final openedPaths = <String>[];
      const text1 =
          '查看 [刘备基本](世界书/角色/刘备/基本.txt)、[越界](../越界.txt) 和 [官网](https://example.com)。';
      const text2 = '已更新为 [关羽基本](./世界书/角色/关羽/基本.txt)。';

      await tester.pumpWidget(
        _wrapApp(
          YggMarkdownView(
            text: text1,
            mode: YggMarkdownMode.agent,
            onOpenWorkspaceFile: openedPaths.add,
          ),
        ),
      );
      await tester.pumpAndSettle();

      final safeSpan = _findSpanWithText(tester, '刘备基本');
      expect(safeSpan?.span.recognizer, isA<TapGestureRecognizer>());
      (safeSpan!.span.recognizer! as TapGestureRecognizer).onTap!();
      expect(openedPaths, <String>['世界书/角色/刘备/基本.txt']);

      final unsafeSpan = _findSpanWithText(tester, '越界');
      expect(unsafeSpan?.span.recognizer, isNull);
      final externalSpan = _findSpanWithText(tester, '官网');
      expect(externalSpan?.span.recognizer, isNull);

      // 更新文本后旧 recognizer 应被安全释放，新链接可点击
      await tester.pumpWidget(
        _wrapApp(
          YggMarkdownView(
            text: text2,
            mode: YggMarkdownMode.agent,
            onOpenWorkspaceFile: openedPaths.add,
          ),
        ),
      );
      await tester.pumpAndSettle();

      final nextSpan = _findSpanWithText(tester, '关羽基本');
      expect(nextSpan?.span.recognizer, isA<TapGestureRecognizer>());
      (nextSpan!.span.recognizer! as TapGestureRecognizer).onTap!();
      expect(openedPaths, <String>['世界书/角色/刘备/基本.txt', '世界书/角色/关羽/基本.txt']);

      // 销毁组件无异常
      await tester.pumpWidget(_wrapApp(const SizedBox.shrink()));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });

    testWidgets('prose 模式渲染叙事行内语法、分隔线与末尾光标且不渲染工程代码块框', (
      WidgetTester tester,
    ) async {
      const prose = '''
# 仍按正文显示

**加粗** 与 *斜体* 以及 ygg_map_tree 保持叙事节奏。

---

> 低声道：「夜色渐深。」

```yaml
key: value
```''';

      const cursorKey = Key('test-prose-cursor');
      await tester.pumpWidget(
        _wrapApp(
          const SelectionArea(
            child: SingleChildScrollView(
              child: YggMarkdownView(
                text: prose,
                mode: YggMarkdownMode.prose,
                trailingInlineSpan: WidgetSpan(
                  alignment: PlaceholderAlignment.middle,
                  child: SizedBox(key: cursorKey, width: 7, height: 16),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(SelectableText), findsNothing);
      expect(find.textContaining('# 仍按正文显示'), findsOneWidget);
      expect(find.byType(Divider), findsOneWidget);
      expect(find.byIcon(YggIcons.copy), findsNothing);
      expect(find.byKey(cursorKey), findsOneWidget);
      expect(
        _findSpanWithText(tester, '加粗')?.effectiveStyle?.fontWeight,
        FontWeight.w600,
      );
      expect(
        _findSpanWithText(tester, '斜体')?.effectiveStyle?.fontStyle,
        FontStyle.italic,
      );
      expect(_findSpanWithText(tester, 'map'), isNull);
      expect(tester.takeException(), isNull);
    });

    testWidgets('SelectionArea 下跨段落列表与行内代码拖选产生选区，且单段扩为多块不销毁首段节点', (
      WidgetTester tester,
    ) async {
      const singlePara = '第一段包含 `inline_code` 与说明文字。';
      const multiBlock = '$singlePara\n\n- 列表条目含 `item_code` 说明\n\n结尾段落。';

      await tester.pumpWidget(
        _wrapApp(
          const SelectionArea(
            child: SingleChildScrollView(
              child: Padding(
                padding: EdgeInsets.all(16),
                child: YggMarkdownView(
                  text: singlePara,
                  mode: YggMarkdownMode.agent,
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final firstParaBefore = tester.renderObject<RenderParagraph>(
        find.descendant(
          of: find.textContaining('第一段包含'),
          matching: find.byType(RichText),
        ),
      );

      await tester.pumpWidget(
        _wrapApp(
          const SelectionArea(
            child: SingleChildScrollView(
              child: Padding(
                padding: EdgeInsets.all(16),
                child: YggMarkdownView(
                  text: multiBlock,
                  mode: YggMarkdownMode.agent,
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final firstParaAfter = tester.renderObject<RenderParagraph>(
        find.descendant(
          of: find.textContaining('第一段包含'),
          matching: find.byType(RichText),
        ),
      );
      expect(identical(firstParaBefore, firstParaAfter), isTrue);

      final startFinder = find.textContaining('第一段包含');
      final endFinder = find.textContaining('列表条目含');
      final startRect = tester.getRect(startFinder);
      final endRect = tester.getRect(endFinder);
      final gesture = await tester.startGesture(
        startRect.topLeft + const Offset(2, 8),
        kind: PointerDeviceKind.mouse,
      );
      await tester.pump();
      await gesture.moveTo(endRect.bottomRight - const Offset(2, 4));
      await tester.pump();
      await gesture.up();
      await tester.pumpAndSettle();

      final paragraphs = find
          .descendant(
            of: find.byType(YggMarkdownView),
            matching: find.byType(RichText),
          )
          .evaluate()
          .map((Element e) => e.renderObject)
          .whereType<RenderParagraph>()
          .toList();
      final selectedParagraphs = paragraphs
          .where((RenderParagraph p) => p.selections.isNotEmpty)
          .toList();
      expect(selectedParagraphs.length, greaterThanOrEqualTo(2));
      expect(tester.takeException(), isNull);
    });

    testWidgets(
      'AgentAssistantPanel 代码块上发送纵向滚轮直接驱动外层滚动，PlayPage 正文零 SelectableText',
      (WidgetTester tester) async {
        tester.view.physicalSize = const Size(800, 600);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.reset);

        final longCode = List<String>.generate(
          50,
          (int i) =>
              'line_$i: value_${i}_with_extra_horizontal_content_to_overflow_width',
        ).join('\n');
        final longMarkdown = '说明文字。\n\n```yaml\n$longCode\n```\n\n结尾说明。';
        final gw = _MarkdownTestGateway(longNarration: '');

        await tester.pumpWidget(
          _wrapApp(
            AgentAssistantPanel(
              gateway: gw,
              appDataDir: '/tmp/app',
              target: const AgentProjectTarget.managedWorld(
                appDataDir: '/tmp/app',
                worldId: 'w-md-wheel',
              ),
              settings: defaultAppSettings(),
              onOpenSettings: () {},
              initialTurns: <AgentChatTurn>[
                AgentChatTurn(
                  id: 't1',
                  userPrompt: '生成 YAML',
                  assistantText: longMarkdown,
                ),
              ],
            ),
          ),
        );
        await tester.pumpAndSettle();

        final scrollFinder = find.byKey(const Key('agent-chat-scroll-view'));
        expect(
          find.descendant(
            of: scrollFinder,
            matching: find.byType(SelectableText),
          ),
          findsNothing,
        );
        final controller = tester
            .widget<SingleChildScrollView>(scrollFinder)
            .controller!;
        expect(controller.offset, 0);
        expect(controller.position.maxScrollExtent, greaterThan(200));

        // 鼠标悬停在横向代码块可见区域上发送纵向滚轮，外层对话容器应正常滚动
        final codeTextFinder = find.textContaining('line_0:');
        expect(codeTextFinder, findsOneWidget);
        final scrollRect = tester.getRect(scrollFinder);
        final codeTopLeft = tester.getTopLeft(codeTextFinder);
        final codePoint = Offset(
          (codeTopLeft.dx + 40).clamp(
            scrollRect.left + 10,
            scrollRect.right - 10,
          ),
          (codeTopLeft.dy + 24).clamp(
            scrollRect.top + 10,
            scrollRect.bottom - 10,
          ),
        );
        final pointer = TestPointer(1, PointerDeviceKind.mouse);
        await tester.sendEventToBinding(pointer.hover(codePoint));
        await tester.pump();
        await tester.sendEventToBinding(pointer.scroll(const Offset(0, 240)));
        await tester.pump();
        expect(controller.offset, greaterThan(0));
        expect(tester.takeException(), isNull);

        // PlayPage 阅读流外层包有 SelectionArea + Scrollbar 且内部零 SelectableText
        final longNarration = List<String>.generate(
          30,
          (int i) => '第 ${i + 1} 段：**海雾**漫过 *石堤*，灯塔光束掠过海面。',
        ).join('\n\n');
        final playGw = _MarkdownTestGateway(longNarration: longNarration);
        await tester.pumpWidget(
          _wrapApp(
            PlayPage(
              gateway: playGw,
              appDataDir: '/tmp/app',
              worldId: 'w-play-md',
              settings: defaultAppSettings(),
              onSettingsUpdated: (_) {},
              themeMode: ThemeMode.light,
              onToggleTheme: () {},
            ),
          ),
        );
        await tester.pumpAndSettle();

        final playListFinder = find.descendant(
          of: find.byType(PlayPage),
          matching: find.byType(ListView),
        );
        expect(playListFinder, findsOneWidget);
        expect(
          find.descendant(
            of: playListFinder,
            matching: find.byType(SelectableText),
          ),
          findsNothing,
        );
        expect(
          find.ancestor(
            of: playListFinder,
            matching: find.byType(SelectionArea),
          ),
          findsOneWidget,
        );
        expect(
          find.ancestor(of: playListFinder, matching: find.byType(Scrollbar)),
          findsOneWidget,
        );
        final playList = tester.widget<ListView>(playListFinder);
        expect(playList.primary, isFalse);
        expect(playList.controller, isNotNull);

        final playPointer = TestPointer(2, PointerDeviceKind.mouse);
        await tester.sendEventToBinding(
          playPointer.hover(tester.getCenter(playListFinder)),
        );
        await tester.pump();
        await tester.sendEventToBinding(
          playPointer.scroll(const Offset(0, 240)),
        );
        await tester.pump();
        expect(playList.controller!.offset, greaterThan(0));
        expect(tester.takeException(), isNull);
      },
    );
  });
}
