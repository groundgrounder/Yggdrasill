import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/features/ide/ide_yaml_editor.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_relation_graph.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/ide_models.dart';
import 'package:yggdrasill_client/models/ide_visual_models.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/theme/ygg_tokens.dart';

void main() {
  List<TextStyle?> customTextStyles(TextTheme textTheme) => <TextStyle?>[
    textTheme.headlineMedium,
    textTheme.titleLarge,
    textTheme.titleMedium,
    textTheme.bodyLarge,
    textTheme.bodyMedium,
    textTheme.bodySmall,
    textTheme.labelLarge,
    textTheme.labelMedium,
    textTheme.labelSmall,
  ];

  group('Cross-platform UI & monospace typography', () {
    test('Windows resolves Segoe UI + Microsoft YaHei UI and Cascadia Mono + Consolas', () {
      const platform = TargetPlatform.windows;
      const expectedUiFallback = <String>[
        'Microsoft YaHei UI',
        'Microsoft YaHei',
        'Noto Sans CJK SC',
        'sans-serif',
      ];
      const expectedMonoFallback = <String>[
        'Consolas',
        'Microsoft YaHei UI',
        'Microsoft YaHei',
        'Noto Sans CJK SC',
        'monospace',
        'sans-serif',
      ];

      expect(yggUiFontFamily(platform: platform), 'Segoe UI');
      expect(yggUiFontFallback(platform: platform), expectedUiFallback);
      expect(yggUiFontFallback(platform: platform).first, 'Microsoft YaHei UI');
      expect(yggMonoFontFamily(platform: platform), 'Cascadia Mono');
      expect(yggMonoFontFallback(platform: platform), expectedMonoFallback);

      final readingStyle = const YggReadingTypography().bodyStyle(
        YggThemeTokens.paperLight.inkPrimary,
        platform: platform,
      );
      expect(readingStyle.fontFamily, 'Segoe UI');
      expect(readingStyle.fontFamilyFallback, expectedUiFallback);
      expect(readingStyle.locale, const Locale('zh', 'CN'));

      final monoStyle = yggMonoTextStyle(platform: platform, fontSize: 13.5);
      expect(monoStyle.fontFamily, 'Cascadia Mono');
      expect(monoStyle.fontFamilyFallback, expectedMonoFallback);
      expect(monoStyle.fontFamilyFallback, isNot(contains('YggSans')));
      expect(monoStyle.locale, const Locale('zh', 'CN'));

      for (final theme in <ThemeData>[
        YggTheme.light(platform: platform),
        YggTheme.dark(platform: platform),
      ]) {
        expect(theme.platform, platform);
        for (final style in customTextStyles(theme.textTheme)) {
          expect(style, isNotNull);
          expect(style!.fontFamily, 'Segoe UI');
          expect(style.fontFamilyFallback, expectedUiFallback);
          expect(style.fontFamilyFallback, isNot(contains('YggSans')));
          expect(style.locale, const Locale('zh', 'CN'));
        }
        expect(theme.chipTheme.labelStyle?.fontFamily, 'Segoe UI');
        expect(theme.chipTheme.labelStyle?.fontFamilyFallback, expectedUiFallback);
        expect(theme.chipTheme.labelStyle?.locale, const Locale('zh', 'CN'));
        expect(theme.snackBarTheme.contentTextStyle?.fontFamily, 'Segoe UI');
        expect(
          theme.snackBarTheme.contentTextStyle?.fontFamilyFallback,
          expectedUiFallback,
        );
        expect(
          theme.snackBarTheme.contentTextStyle?.locale,
          const Locale('zh', 'CN'),
        );
      }
    });

    test('macOS & iOS preserve native SF Pro (null family) + PingFang SC and SF Mono + Menlo', () {
      const expectedUiFallback = <String>[
        'PingFang SC',
        'Hiragino Sans GB',
        'Noto Sans CJK SC',
        'sans-serif',
      ];
      const expectedMonoFallback = <String>[
        'Menlo',
        'PingFang SC',
        'Hiragino Sans GB',
        'Noto Sans CJK SC',
        'monospace',
        'sans-serif',
      ];

      for (final platform in const <TargetPlatform>[
        TargetPlatform.macOS,
        TargetPlatform.iOS,
      ]) {
        expect(yggUiFontFamily(platform: platform), isNull);
        expect(yggUiFontFallback(platform: platform), expectedUiFallback);
        expect(yggUiFontFallback(platform: platform).first, 'PingFang SC');
        expect(yggMonoFontFamily(platform: platform), 'SF Mono');
        expect(yggMonoFontFallback(platform: platform), expectedMonoFallback);

        final readingStyle = const YggReadingTypography().bodyStyle(
          YggThemeTokens.paperLight.inkPrimary,
          platform: platform,
        );
        expect(readingStyle.fontFamily, isNull);
        expect(readingStyle.fontFamilyFallback, expectedUiFallback);
        expect(readingStyle.locale, const Locale('zh', 'CN'));

        final monoStyle = yggMonoTextStyle(platform: platform, fontSize: 12.5);
        expect(monoStyle.fontFamily, 'SF Mono');
        expect(monoStyle.fontFamilyFallback, expectedMonoFallback);
        expect(monoStyle.locale, const Locale('zh', 'CN'));

        for (final theme in <ThemeData>[
          YggTheme.light(platform: platform),
          YggTheme.dark(platform: platform),
        ]) {
          expect(theme.platform, platform);
          for (final style in customTextStyles(theme.textTheme)) {
            expect(style, isNotNull);
            expect(style!.fontFamily, isNot('Segoe UI'));
            expect(style.fontFamily, isNot('Roboto'));
            expect(style.fontFamilyFallback, expectedUiFallback);
            expect(style.fontFamilyFallback, isNot(contains('YggSans')));
            expect(style.locale, const Locale('zh', 'CN'));
          }
          expect(theme.chipTheme.labelStyle?.fontFamily, isNull);
          expect(
            theme.chipTheme.labelStyle?.fontFamilyFallback,
            expectedUiFallback,
          );
          expect(theme.chipTheme.labelStyle?.locale, const Locale('zh', 'CN'));
          expect(theme.snackBarTheme.contentTextStyle?.fontFamily, isNull);
          expect(
            theme.snackBarTheme.contentTextStyle?.fontFamilyFallback,
            expectedUiFallback,
          );
          expect(
            theme.snackBarTheme.contentTextStyle?.locale,
            const Locale('zh', 'CN'),
          );
        }
      }
    });

    test('Linux & Android prioritize Noto Sans CJK SC and concrete mono families without YggSans', () {
      const expectedUiFallback = <String>[
        'Noto Sans CJK SC',
        'Source Han Sans SC',
        'Noto Sans SC',
        'WenQuanYi Micro Hei',
        'WenQuanYi Zen Hei',
        'Droid Sans Fallback',
        'PingFang SC',
        'Hiragino Sans GB',
        'Microsoft YaHei UI',
        'Microsoft YaHei',
        'MiSans',
        'DengXian',
        'SimHei',
        'sans-serif',
      ];
      const expectedMonoFallback = <String>[
        'DejaVu Sans Mono',
        'Liberation Mono',
        'Noto Sans Mono',
        'Roboto Mono',
        'Droid Sans Mono',
        'Noto Sans Mono CJK SC',
        'Source Han Mono SC',
        'Sarasa Mono SC',
        'WenQuanYi Micro Hei Mono',
        'Noto Sans CJK SC',
        'Source Han Sans SC',
        'Noto Sans SC',
        'WenQuanYi Micro Hei',
        'WenQuanYi Zen Hei',
        'Droid Sans Fallback',
        'PingFang SC',
        'Hiragino Sans GB',
        'Microsoft YaHei UI',
        'Microsoft YaHei',
        'MiSans',
        'DengXian',
        'SimHei',
        'sans-serif',
      ];
      const expectedMonoFamily = <TargetPlatform, String>{
        TargetPlatform.linux: 'DejaVu Sans Mono',
        TargetPlatform.android: 'Roboto Mono',
      };

      expect(kYggMonoFontFallbackOther, expectedMonoFallback);
      expect(kYggMonoFontFallbackOther, hasLength(23));
      expect(kYggMonoFontFallbackOther, isNot(contains('monospace')));

      for (final platform in const <TargetPlatform>[
        TargetPlatform.linux,
        TargetPlatform.android,
      ]) {
        expect(yggUiFontFamily(platform: platform), isNull);
        expect(yggUiFontFallback(platform: platform), expectedUiFallback);
        expect(yggUiFontFallback(platform: platform).first, 'Noto Sans CJK SC');
        expect(yggMonoFontFamily(platform: platform), expectedMonoFamily[platform]);
        expect(yggMonoFontFallback(platform: platform), expectedMonoFallback);

        final readingStyle = const YggReadingTypography().bodyStyle(
          YggThemeTokens.charcoalDark.inkPrimary,
          platform: platform,
        );
        expect(readingStyle.fontFamily, isNull);
        expect(readingStyle.fontFamilyFallback, expectedUiFallback);
        expect(readingStyle.locale, const Locale('zh', 'CN'));

        final monoStyle = yggMonoTextStyle(platform: platform);
        expect(monoStyle.fontFamily, expectedMonoFamily[platform]);
        expect(monoStyle.fontFamilyFallback, expectedMonoFallback);
        expect(monoStyle.locale, const Locale('zh', 'CN'));

        for (final theme in <ThemeData>[
          YggTheme.light(platform: platform),
          YggTheme.dark(platform: platform),
        ]) {
          expect(theme.platform, platform);
          for (final style in customTextStyles(theme.textTheme)) {
            expect(style, isNotNull);
            expect(style!.fontFamilyFallback, expectedUiFallback);
            expect(style.fontFamilyFallback, isNot(contains('YggSans')));
            expect(style.locale, const Locale('zh', 'CN'));
          }
          expect(theme.chipTheme.labelStyle?.fontFamily, isNull);
          expect(
            theme.chipTheme.labelStyle?.fontFamilyFallback,
            expectedUiFallback,
          );
          expect(theme.chipTheme.labelStyle?.locale, const Locale('zh', 'CN'));
          expect(theme.snackBarTheme.contentTextStyle?.fontFamily, isNull);
          expect(
            theme.snackBarTheme.contentTextStyle?.fontFamilyFallback,
            expectedUiFallback,
          );
          expect(
            theme.snackBarTheme.contentTextStyle?.locale,
            const Locale('zh', 'CN'),
          );
        }
      }
    });

    test('yggMonoFontFamily never returns generic monospace on any platform', () {
      for (final platform in TargetPlatform.values) {
        expect(
          yggMonoFontFamily(platform: platform),
          isNot('monospace'),
          reason: '$platform 不得回退到泛型 monospace 别名',
        );
      }
      expect(
        yggMonoFontFamily(platform: TargetPlatform.android),
        'Roboto Mono',
      );
      expect(
        yggMonoFontFamily(platform: TargetPlatform.linux),
        'DejaVu Sans Mono',
      );
    });

    test('Compatibility kYggMonoFontFallback covers cross-platform fonts without YggSans', () {
      expect(
        kYggMonoFontFallback,
        containsAll(<String>[
          'Cascadia Mono',
          'Consolas',
          'DejaVu Sans Mono',
          'Liberation Mono',
          'Noto Sans Mono',
          'Source Han Mono SC',
          'Sarasa Mono SC',
          'Microsoft YaHei UI',
          'Microsoft YaHei',
          'Noto Sans CJK SC',
          'Noto Sans SC',
          'WenQuanYi Micro Hei',
          'WenQuanYi Zen Hei',
          'MiSans',
        ]),
      );
      expect(kYggMonoFontFallback, isNot(contains('YggSans')));
    });

    test('Mono fallback chain contains every UI fallback in order and blocks non-simplified variants', () {
      var cursor = 0;
      for (final font in kYggUiFontFallbackOther) {
        final at = kYggMonoFontFallbackOther.indexOf(font, cursor);
        expect(
          at,
          greaterThanOrEqualTo(cursor),
          reason: '等宽回退链缺少或乱序 UI 回退字体：$font',
        );
        cursor = at + 1;
      }

      expect(
        kYggMonoFontFallbackOther.take(3).toList(),
        const <String>[
          'DejaVu Sans Mono',
          'Liberation Mono',
          'Noto Sans Mono',
        ],
      );

      const bannedExact = <String>{
        'YggSans',
        'SimSun',
        'NSimSun',
        'MS Gothic',
        'MS PGothic',
        'Yu Gothic',
      };
      final bannedVariantRe = RegExp(r'(?:^|[-\s])(?:JP|TC|HK|KR)(?:$|[-\s])');
      final chains = <String, List<String>>{
        'windows-ui': kYggUiFontFallbackWindows,
        'windows-mono': kYggMonoFontFallbackWindows,
        'apple-ui': kYggUiFontFallbackApple,
        'apple-mono': kYggMonoFontFallbackApple,
        'other-ui': kYggUiFontFallbackOther,
        'other-mono': kYggMonoFontFallbackOther,
        'compat-mono': kYggMonoFontFallback,
      };
      for (final entry in chains.entries) {
        for (final font in entry.value) {
          expect(
            bannedExact.contains(font),
            isFalse,
            reason: '${entry.key} 混入禁用字体：$font',
          );
          expect(
            bannedVariantRe.hasMatch(font),
            isFalse,
            reason: '${entry.key} 混入非简体字形变体：$font',
          );
        }
      }
    });

    test('yggMonoTextStyle respects explicit locale over base and default', () {
      const custom = Locale('zh', 'TW');
      final bare = yggMonoTextStyle(locale: custom, fontSize: 12);
      expect(bare.locale, custom);
      final merged = yggMonoTextStyle(
        base: const TextStyle(locale: Locale('ja', 'JP')),
        locale: custom,
      );
      expect(merged.locale, custom);
      final inherited = yggMonoTextStyle(
        base: const TextStyle(locale: Locale('en', 'US')),
      );
      expect(inherited.locale, const Locale('en', 'US'));
      final fallback = yggMonoTextStyle(base: const TextStyle());
      expect(fallback.locale, const Locale('zh', 'CN'));
    });

    testWidgets('IdeYamlEditor locks line box height with forceStrutHeight and platform mono font', (
      WidgetTester tester,
    ) async {
      final controller = YggYamlTextController(text: '事件ID: 桃园结义\n事件标题: 桃园三结义');
      final scrollController = ScrollController();
      addTearDown(controller.dispose);
      addTearDown(scrollController.dispose);

      await tester.pumpWidget(
        MaterialApp(
          theme: YggTheme.light(platform: TargetPlatform.windows),
          locale: const Locale('zh'),
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: Scaffold(
            body: IdeYamlEditor(
              filePath: '世界书/历史/事件/桃园结义/事件.txt',
              controller: controller,
              scrollController: scrollController,
              diagnostics: const <IdeDiagnostic>[],
              symbols: const <IdeSymbol>[],
              references: const <IdeReference>[],
              softWrap: false,
              onChanged: (_) {},
              onSaveShortcut: () {},
              onJumpToSymbol: (_, _) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final textField = tester.widget<TextField>(
        find.byKey(const Key('ide-yaml-textfield')),
      );
      expect(textField.style?.fontFamily, 'Cascadia Mono');
      expect(
        textField.style?.fontFamilyFallback,
        yggMonoFontFallback(platform: TargetPlatform.windows),
      );
      expect(textField.style?.locale, const Locale('zh', 'CN'));
      expect(textField.strutStyle, isNotNull);
      expect(textField.strutStyle!.forceStrutHeight, isTrue);
      expect(textField.strutStyle!.fontFamily, 'Cascadia Mono');
      expect(
        textField.strutStyle!.fontFamilyFallback,
        yggMonoFontFallback(platform: TargetPlatform.windows),
      );
      expect(textField.strutStyle!.fontSize, 13.5);
      expect(textField.strutStyle!.height, closeTo(22.0 / 13.5, 0.0001));

      final gutterLine1 = tester.widget<Text>(
        find.descendant(
          of: find.byKey(const Key('ide-gutter-line-1')),
          matching: find.text('1'),
        ),
      );
      expect(gutterLine1.style?.fontFamily, 'Cascadia Mono');
      expect(
        gutterLine1.style?.fontFamilyFallback,
        yggMonoFontFallback(platform: TargetPlatform.windows),
      );
    });

    testWidgets('IdeYamlEditor on Linux uses concrete mono family and locks simplified Chinese locale', (
      WidgetTester tester,
    ) async {
      final controller = YggYamlTextController(text: '事件ID: 桃园结义\n事件标题: 桃园三结义');
      final scrollController = ScrollController();
      addTearDown(controller.dispose);
      addTearDown(scrollController.dispose);

      await tester.pumpWidget(
        MaterialApp(
          theme: YggTheme.light(platform: TargetPlatform.linux),
          locale: const Locale('zh'),
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: Scaffold(
            body: IdeYamlEditor(
              filePath: '世界书/历史/事件/桃园结义/事件.txt',
              controller: controller,
              scrollController: scrollController,
              diagnostics: const <IdeDiagnostic>[],
              symbols: const <IdeSymbol>[],
              references: const <IdeReference>[],
              softWrap: false,
              onChanged: (_) {},
              onSaveShortcut: () {},
              onJumpToSymbol: (_, _) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final textField = tester.widget<TextField>(
        find.byKey(const Key('ide-yaml-textfield')),
      );
      expect(textField.style?.fontFamily, 'DejaVu Sans Mono');
      expect(textField.style?.fontFamily, isNot('monospace'));
      expect(textField.strutStyle?.fontFamily, 'DejaVu Sans Mono');
      expect(textField.strutStyle?.fontFamily, isNot('monospace'));
      expect(textField.style?.locale, const Locale('zh', 'CN'));
      expect(
        textField.style?.fontFamilyFallback,
        yggMonoFontFallback(platform: TargetPlatform.linux),
      );
      expect(
        textField.strutStyle?.fontFamilyFallback,
        yggMonoFontFallback(platform: TargetPlatform.linux),
      );
    });

    testWidgets('IdeRelationGraphView inherits Windows UI font stack from labelSmall', (
      WidgetTester tester,
    ) async {
      final graph = IdeRelationGraphModel(
        nodes: const <IdeRelationNode>[
          IdeRelationNode(
            id: 'group:刘备',
            entityId: '刘备',
            type: 'group',
            label: '刘备',
            subtitle: '',
            category: '主角',
            pack: '蜀汉',
            file: '',
            line: 1,
            degree: 1,
            x: 320,
            y: 260,
          ),
          IdeRelationNode(
            id: 'group:关羽',
            entityId: '关羽',
            type: 'group',
            label: '关羽',
            subtitle: '',
            category: '主角',
            pack: '蜀汉',
            file: '',
            line: 1,
            degree: 1,
            x: 540,
            y: 260,
          ),
        ],
        edges: const <IdeRelationEdge>[
          IdeRelationEdge(
            id: 'e-1',
            from: 'group:刘备',
            to: 'group:关羽',
            relationType: 'character_relation',
            label: '结义兄弟',
            directed: true,
            file: '',
            line: 1,
          ),
        ],
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: YggTheme.light(platform: TargetPlatform.windows),
          locale: const Locale('zh'),
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: Scaffold(
            body: IdeRelationGraphView(
              graph: graph,
              initialFocusedNodeId: 'group:刘备',
              onOpenSource: (_, _) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final ctx = tester.element(find.byKey(const Key('ide-vis-relation-graph')));
      final labelSmall = Theme.of(ctx).textTheme.labelSmall;
      expect(labelSmall?.fontFamily, 'Segoe UI');
      expect(
        labelSmall?.fontFamilyFallback,
        yggUiFontFallback(platform: TargetPlatform.windows),
      );
      expect(find.byKey(const Key('ide-rel-node-group:刘备')), findsOneWidget);
    });

    test('Static source guard: zero bare Menlo/monospace outside ygg_tokens.dart and zero YggSans in lib/', () {
      final bareMonoRe = RegExp(
        r'''fontFamily\s*:\s*['"](?:Menlo|monospace)['"]''',
      );
      final yggSansRe = RegExp(r'''['"]YggSans['"]''');

      final libFiles = Directory('lib')
          .listSync(recursive: true)
          .whereType<File>()
          .where((f) {
            final norm = f.path.replaceAll('\\', '/');
            return norm.endsWith('.dart') &&
                !norm.startsWith('lib/l10n/') &&
                !norm.startsWith('lib/bridge/generated/');
          })
          .toList();

      final bareMonoHits = <String>[];
      final yggSansHits = <String>[];

      for (final file in libFiles) {
        final normPath = file.path.replaceAll('\\', '/');
        final content = file.readAsStringSync();
        final withoutBlockComments = content.replaceAllMapped(
          RegExp(r'/\*[\s\S]*?\*/'),
          (m) => m.group(0)!.replaceAll(RegExp(r'[^\n]'), ''),
        );
        final lines = withoutBlockComments.split('\n');
        for (var i = 0; i < lines.length; i++) {
          final codeOnly = lines[i].replaceFirst(RegExp(r'//.*$'), '');
          if (yggSansRe.hasMatch(codeOnly)) {
            yggSansHits.add('$normPath:${i + 1}: ${codeOnly.trim()}');
          }
          if (normPath != 'lib/theme/ygg_tokens.dart' &&
              bareMonoRe.hasMatch(codeOnly)) {
            bareMonoHits.add('$normPath:${i + 1}: ${codeOnly.trim()}');
          }
        }
      }

      expect(
        yggSansHits,
        isEmpty,
        reason: '发现残余不存在字体 YggSans：\n${yggSansHits.join('\n')}',
      );
      expect(
        bareMonoHits,
        isEmpty,
        reason: '发现 ygg_tokens.dart 之外的裸硬编码等宽字体：\n${bareMonoHits.join('\n')}',
      );
    });
  });
}
