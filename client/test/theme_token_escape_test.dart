import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:yggdrasill_client/theme/ygg_icons.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/theme/ygg_tokens.dart';

/// 主题令牌逃逸、死常量、图标方向与核心子主题门禁测试。
void main() {
  String stripDartComments(String source) {
    final withoutBlock = source.replaceAllMapped(
      RegExp(r'/\*[\s\S]*?\*/'),
      (Match m) => m.group(0)!.replaceAll(RegExp(r'[^\n]'), ''),
    );
    return withoutBlock.replaceAll(RegExp(r'//[^\n]*'), '');
  }

  List<File> listProdDartFiles(String dirPath) {
    final dir = Directory(dirPath);
    if (!dir.existsSync()) return const <File>[];
    return dir
        .listSync(recursive: true)
        .whereType<File>()
        .where((File f) {
          final norm = f.path.replaceAll('\\', '/');
          return norm.endsWith('.dart') &&
              !norm.contains('/generated/') &&
              !norm.endsWith('.g.dart') &&
              !norm.endsWith('.freezed.dart');
        })
        .toList()
      ..sort((File a, File b) => a.path.compareTo(b.path));
  }

  group('Theme token escape & hygiene gate', () {
    test(
      'features and widgets contain zero Color(0x...) literals outside domain allowlists',
      () {
        const allowlistedFiles = <String, String>{
          'lib/features/ide/ide_terminal_dock.dart':
              'xterm ANSI 16 色与搜索高亮领域色板',
          'lib/features/ide/visuals/ide_world_map_svg.dart':
              'W3C SVG 规范默认色与十六进制解析器',
        };
        final colorLiteral = RegExp(r'\bColor\s*\(\s*0x[0-9A-Fa-f]+');
        final targets = <File>[
          ...listProdDartFiles('lib/features'),
          ...listProdDartFiles('lib/widgets'),
        ];

        final violations = <String>[];
        for (final file in targets) {
          final norm = file.path.replaceAll('\\', '/');
          if (allowlistedFiles.containsKey(norm)) continue;
          final codeOnly = stripDartComments(file.readAsStringSync());
          final lines = codeOnly.split('\n');
          for (var i = 0; i < lines.length; i++) {
            if (colorLiteral.hasMatch(lines[i])) {
              violations.add('$norm:${i + 1}: ${lines[i].trim()}');
            }
          }
        }

        expect(
          violations,
          isEmpty,
          reason:
              '发现 ${violations.length} 处硬编码 Color(0x...) 令牌逃逸：\n'
              '${violations.join('\n')}',
        );
      },
    );

    test('YggIcons and YggSpacing have zero dead constants in lib/', () {
      final iconsSource = File('lib/theme/ygg_icons.dart').readAsStringSync();
      final tokensSource = File('lib/theme/ygg_tokens.dart').readAsStringSync();

      final iconNames = RegExp(r'static\s+const\s+IconData\s+(\w+)\s*=')
          .allMatches(iconsSource)
          .map((Match m) => m.group(1)!)
          .toList();
      final spacingBlock = RegExp(
        r'class\s+YggSpacing\s*\{([^}]*)\}',
      ).firstMatch(tokensSource)!.group(1)!;
      final spacingNames = RegExp(r'static\s+const\s+double\s+(\w+)\s*=')
          .allMatches(spacingBlock)
          .map((Match m) => m.group(1)!)
          .toList();

      expect(iconNames, isNotEmpty);
      expect(spacingNames, isNotEmpty);

      final prodCode = listProdDartFiles('lib')
          .where((File f) {
            final norm = f.path.replaceAll('\\', '/');
            return !norm.startsWith('lib/l10n/') &&
                !norm.startsWith('lib/bridge/generated/');
          })
          .map((File f) => stripDartComments(f.readAsStringSync()))
          .join('\n');

      final deadIcons = iconNames
          .where((String name) => !RegExp('\\bYggIcons\\.$name\\b').hasMatch(prodCode))
          .toList();
      final deadSpacings = spacingNames
          .where(
            (String name) =>
                !RegExp('\\bYggSpacing\\.$name\\b').hasMatch(prodCode),
          )
          .toList();

      expect(
        deadIcons,
        isEmpty,
        reason: 'YggIcons 存在零引用死常量：${deadIcons.join(', ')}',
      );
      expect(
        deadSpacings,
        isEmpty,
        reason: 'YggSpacing 存在零引用死常量：${deadSpacings.join(', ')}',
      );
    });

    test('import and export icon directions match tray semantics', () {
      expect(YggIcons.importFile, LucideIcons.download);
      expect(YggIcons.exportFile, LucideIcons.upload);
    });

    test(
      'YggTheme.light/dark configure inputDecorationTheme, dialogTheme, and bottomSheetTheme with token radii',
      () {
        for (final preset in YggThemePreset.values) {
          for (final theme in <ThemeData>[
            YggTheme.light(preset: preset),
            YggTheme.dark(preset: preset),
          ]) {
            final tokens = theme.extension<YggThemeTokens>()!;
            expect(tokens.preset, preset);

            final input = theme.inputDecorationTheme;
            final expectedInputRadius = BorderRadius.circular(tokens.radiusSm);
            for (final border in <InputBorder?>[
              input.border,
              input.enabledBorder,
              input.focusedBorder,
              input.errorBorder,
              input.focusedErrorBorder,
              input.disabledBorder,
            ]) {
              expect(border, isA<OutlineInputBorder>());
              expect(
                (border! as OutlineInputBorder).borderRadius,
                expectedInputRadius,
              );
            }

            final dialog = theme.dialogTheme;
            expect(dialog.backgroundColor, tokens.surface);
            expect(dialog.surfaceTintColor, Colors.transparent);
            expect(dialog.elevation, 0);
            expect(dialog.shape, isA<RoundedRectangleBorder>());
            expect(
              (dialog.shape! as RoundedRectangleBorder).borderRadius,
              BorderRadius.circular(tokens.radiusLg),
            );

            final sheet = theme.bottomSheetTheme;
            expect(sheet.backgroundColor, tokens.surface);
            expect(sheet.surfaceTintColor, Colors.transparent);
            expect(sheet.elevation, 0);
            expect(sheet.shape, isA<RoundedRectangleBorder>());
            expect(
              (sheet.shape! as RoundedRectangleBorder).borderRadius,
              BorderRadius.vertical(top: Radius.circular(tokens.radiusLg)),
            );

            final selection = theme.textSelectionTheme;
            final isDark = theme.brightness == Brightness.dark;
            expect(selection.cursorColor, tokens.accentPrimary);
            expect(selection.selectionHandleColor, tokens.semanticInfo);
            expect(selection.selectionColor, isNotNull);
            expect(selection.selectionColor!.a, greaterThan(0));
            expect(selection.selectionColor!.a, lessThan(1));
            expect(
              selection.selectionColor,
              tokens.semanticInfo.withValues(alpha: isDark ? 0.36 : 0.24),
            );
          }
        }
      },
    );
  });
}
