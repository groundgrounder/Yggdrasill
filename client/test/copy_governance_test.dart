import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// UI 文案治理自动化门禁（遵循 `ui-copy-guidelines` 与 `D-2026-12-09-02`）：
/// 直接消费 `lib/l10n/copy-glossary.json`、`lib/l10n/app_zh.arb` 与生产源码，
/// 机械校验词典禁词、诊断域隔离、单点聚焦、标点/单位/方位词、零死 key 与零硬编码中文。
void main() {
  final glossaryFile = File('lib/l10n/copy-glossary.json');
  final arbFile = File('lib/l10n/app_zh.arb');

  late Map<String, dynamic> glossary;
  late Map<String, dynamic> arbRaw;
  late Map<String, String> entries;

  setUpAll(() {
    expect(glossaryFile.existsSync(), isTrue, reason: '缺少 lib/l10n/copy-glossary.json');
    expect(arbFile.existsSync(), isTrue, reason: '缺少 lib/l10n/app_zh.arb');
    glossary = jsonDecode(glossaryFile.readAsStringSync()) as Map<String, dynamic>;
    arbRaw = jsonDecode(arbFile.readAsStringSync()) as Map<String, dynamic>;
    entries = <String, String>{
      for (final e in arbRaw.entries)
        if (!e.key.startsWith('@') && e.value is String) e.key: e.value as String,
    };
  });

  bool containsTerm(String text, String term) {
    final asciiOnly = RegExp(r'^[A-Za-z0-9._\-\s]+$').hasMatch(term);
    if (asciiOnly) {
      final escaped = RegExp.escape(term);
      final re = RegExp(
        '(?<![A-Za-z0-9_])$escaped(?![A-Za-z0-9_])',
        caseSensitive: false,
      );
      return re.hasMatch(text);
    }
    return text.contains(term);
  }

  String stripPlaceholders(String value) =>
      value.replaceAll(RegExp(r'\{[A-Za-z0-9_]+\}'), '');

  bool isDiagnosticKey(String key, List<String> prefixes) =>
      prefixes.any((p) => key.startsWith(p));

  bool isSinglePointTargetKey(
    String key,
    String value,
    List<String> suffixes,
  ) {
    if (key.startsWith('menu')) return true;
    if (suffixes.any((s) => key.endsWith(s))) return true;
    final plain = stripPlaceholders(value).trim();
    return plain.runes.length <= 16;
  }

  group('UI Copy Governance Gate (copy-glossary.json)', () {
    test('1. 词典规范与禁词检查（含诊断域严格隔离与带理由白名单）', () {
      final preferred = (glossary['preferred'] as Map<String, dynamic>).map(
        (k, v) => MapEntry<String, List<String>>(
          k,
          (v as List<dynamic>).map((e) => e.toString()).toList(),
        ),
      );
      final forbidden = (glossary['forbidden'] as List<dynamic>)
          .map((e) => e.toString())
          .toList();
      final diagPrefixes = (glossary['diagnostic_scope_prefixes'] as List<dynamic>)
          .map((e) => e.toString())
          .toList();
      final diagTerms = (glossary['diagnostic_terms'] as List<dynamic>)
          .map((e) => e.toString())
          .toList();
      final keyAllowlists =
          (glossary['key_allowlists'] as Map<String, dynamic>? ??
                  const <String, dynamic>{})
              .map((k, v) => MapEntry<String, String>(k, v.toString()));

      // 验证每条 allowlist 均有非空理由
      for (final allow in keyAllowlists.entries) {
        expect(
          allow.value.trim().isNotEmpty,
          isTrue,
          reason: 'key_allowlists.${allow.key} 必须写明理由',
        );
      }

      final violations = <String>[];
      for (final entry in entries.entries) {
        final key = entry.key;
        final val = entry.value;
        final allowlisted = keyAllowlists.containsKey(key);

        final visibleVal = stripPlaceholders(val);

        if (!allowlisted) {
          for (final pref in preferred.entries) {
            for (final bad in pref.value) {
              if (containsTerm(visibleVal, bad)) {
                violations.add(
                  '$key: 命中废弃同义词「$bad」（应改用「${pref.key}」） -> $val',
                );
              }
            }
          }
          for (final bad in forbidden) {
            if (containsTerm(visibleVal, bad)) {
              violations.add('$key: 命中禁词「$bad」 -> $val');
            }
          }
        }

        if (!isDiagnosticKey(key, diagPrefixes) && !allowlisted) {
          for (final term in diagTerms) {
            if (containsTerm(visibleVal, term)) {
              violations.add('$key: 诊断域专属技术词「$term」泄露至普通界面 -> $val');
            }
          }
        }
      }

      expect(
        violations,
        isEmpty,
        reason: '发现 ${violations.length} 处词典/禁词违规：\n${violations.join('\n')}',
      );
    });

    test('2. 单点聚焦标签检查（0 处违规「A 与 B / A 和 B / A 及 B / A / B」并列短标签与菜单手写快捷键）', () {
      final patterns =
          (glossary['single_point_label_patterns'] as List<dynamic>)
              .map((e) => e.toString())
              .toList();
      final suffixes =
          (glossary['single_point_key_suffixes'] as List<dynamic>)
              .map((e) => e.toString())
              .toList();
      final allowlist =
          (glossary['single_point_allowlist'] as Map<String, dynamic>? ??
                  const <String, dynamic>{})
              .map((k, v) => MapEntry<String, String>(k, v.toString()));

      for (final allow in allowlist.entries) {
        expect(
          allow.value.trim().isNotEmpty,
          isTrue,
          reason: 'single_point_allowlist.${allow.key} 必须写明理由',
        );
      }

      final violations = <String>[];
      final shortcutInMenu = RegExp(r'[（(]\s*(⌘|Ctrl\+|Alt\+|Shift\+)');

      for (final entry in entries.entries) {
        final key = entry.key;
        final val = entry.value;

        if (key.startsWith('menu') && shortcutInMenu.hasMatch(val)) {
          violations.add('$key: 原生菜单文案不得手写括号快捷键 -> $val');
        }

        if (allowlist.containsKey(key)) continue;
        if (!isSinglePointTargetKey(key, val, suffixes)) continue;

        for (final pat in patterns) {
          final checkedVal = pat == '与' ? val.replaceAll('参与', '') : val;
          if (checkedVal.contains(pat)) {
            violations.add('$key: 违规并列短标签命中「$pat」 -> $val');
          }
        }
      }

      expect(
        violations,
        isEmpty,
        reason: '发现 ${violations.length} 处单点聚焦违规：\n${violations.join('\n')}',
      );
    });

    test('3. 标点、单位与过时方位词检查（0 弯引号/……/.../KiB/MiB/磅/短语尾句号/方位词）', () {
      final forbiddenDirs = (glossary['forbidden_directions'] as List<dynamic>)
          .map((e) => e.toString())
          .toList();
      final suffixes =
          (glossary['single_point_key_suffixes'] as List<dynamic>)
              .map((e) => e.toString())
              .toList();

      final violations = <String>[];
      final badUnits = RegExp(r'\b(KiB|MiB)\b|磅');

      for (final entry in entries.entries) {
        final key = entry.key;
        final val = entry.value;
        final plain = stripPlaceholders(val).trim();

        if (val.contains('“') || val.contains('”')) {
          violations.add('$key: 禁止使用弯引号 “”，应统一为「」 -> $val');
        }
        if (val.contains('……') || val.contains('...')) {
          violations.add('$key: 禁止使用 …… 或 ...，应统一为单字符 … -> $val');
        }
        if (badUnits.hasMatch(val)) {
          violations.add('$key: 命中禁用单位（KiB/MiB/磅） -> $val');
        }
        for (final dir in forbiddenDirs) {
          if (val.contains(dir)) {
            violations.add('$key: 命中过时方位词「$dir」 -> $val');
          }
        }
        if (val.endsWith('。')) {
          final isShortOrLabel =
              suffixes.any((s) => key.endsWith(s)) ||
              key.startsWith('menu') ||
              (key.contains('Empty') && plain.runes.length <= 20) ||
              plain.runes.length <= 16;
          if (isShortOrLabel) {
            violations.add('$key: 短标签或简短空态不得带尾句号 -> $val');
          }
        }
      }

      expect(
        violations,
        isEmpty,
        reason: '发现 ${violations.length} 处标点/单位/方位词违规：\n${violations.join('\n')}',
      );
    });

    test('4. 0 废弃死 key（app_zh.arb 每个非 @ key 均在生产代码被引用）', () {
      final prodFiles = Directory('lib')
          .listSync(recursive: true)
          .whereType<File>()
          .where(
            (f) =>
                f.path.endsWith('.dart') &&
                !f.path.startsWith('lib/l10n/') &&
                !f.path.startsWith('lib/bridge/generated/'),
          )
          .toList();

      final allCode = prodFiles.map((f) => f.readAsStringSync()).join('\n');
      final deadKeys = <String>[];

      for (final key in entries.keys) {
        final pattern = RegExp('\\b$key\\b');
        if (!pattern.hasMatch(allCode)) {
          deadKeys.add(key);
        }
      }

      expect(
        deadKeys,
        isEmpty,
        reason: '发现 ${deadKeys.length} 个废弃死 key：\n${deadKeys.join('\n')}',
      );
    });

    test('5. 生产 UI 源码 0 处非注释硬编码中文', () {
      final cjk = RegExp(r'[\u4e00-\u9fff]');
      final hits = <String>[];

      final uiTargets = <File>[
        for (final rootFile in <String>['lib/app.dart', 'lib/main.dart'])
          if (File(rootFile).existsSync()) File(rootFile),
        for (final dir in <String>[
          'lib/features',
          'lib/widgets',
          'lib/theme',
          'lib/utils',
        ])
          if (Directory(dir).existsSync())
            ...Directory(dir)
                .listSync(recursive: true)
                .whereType<File>()
                .where((f) => f.path.endsWith('.dart')),
      ];

      for (final file in uiTargets) {
        final content = file.readAsStringSync();
        // 剥离块注释 /* ... */ 与行注释 // ...
        final withoutBlockComments = content.replaceAll(
          RegExp(r'/\*[\s\S]*?\*/'),
          '',
        );
        final lines = withoutBlockComments.split('\n');
        for (var i = 0; i < lines.length; i++) {
          final codeOnly = lines[i].replaceFirst(RegExp(r'//.*$'), '');
          if (cjk.hasMatch(codeOnly)) {
            hits.add('${file.path}:${i + 1}: ${codeOnly.trim()}');
          }
        }
      }

      expect(
        hits,
        isEmpty,
        reason: '发现 ${hits.length} 处生产 UI 非注释硬编码中文：\n${hits.join('\n')}',
      );
    });
  });
}
