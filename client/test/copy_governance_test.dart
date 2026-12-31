import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// UI 文案治理与视觉卫生自动化门禁（遵循 `copy-standards`、`ui-copy-guidelines` 与 `D-2026-12-09-04`）：
/// 直接消费 `lib/l10n/copy-glossary.json`、`lib/l10n/app_zh.arb` 与生产源码，
/// 机械校验词典禁词、诊断域隔离、单点聚焦与禁 `·` 拼盘、标点/括号/中英空格、
/// 零死 key、零硬编码中文、零应用内 `YggBrandMark` 与零残余 Material `Icons.*`。
void main() {
  final glossaryFile = File('lib/l10n/copy-glossary.json');
  final arbFile = File('lib/l10n/app_zh.arb');
  final enArbFile = File('lib/l10n/app_en.arb');

  late Map<String, dynamic> glossary;
  late Map<String, dynamic> arbRaw;
  late Map<String, String> entries;
  late Map<String, dynamic> enArbRaw;
  late Map<String, String> enEntries;

  setUpAll(() {
    expect(
      glossaryFile.existsSync(),
      isTrue,
      reason: '缺少 lib/l10n/copy-glossary.json',
    );
    expect(arbFile.existsSync(), isTrue, reason: '缺少 lib/l10n/app_zh.arb');
    expect(enArbFile.existsSync(), isTrue, reason: '缺少 lib/l10n/app_en.arb');
    glossary =
        jsonDecode(glossaryFile.readAsStringSync()) as Map<String, dynamic>;
    arbRaw = jsonDecode(arbFile.readAsStringSync()) as Map<String, dynamic>;
    entries = <String, String>{
      for (final e in arbRaw.entries)
        if (!e.key.startsWith('@') && e.value is String) e.key: e.value as String,
    };
    enArbRaw = jsonDecode(enArbFile.readAsStringSync()) as Map<String, dynamic>;
    enEntries = <String, String>{
      for (final e in enArbRaw.entries)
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

  bool hasPlaceholder(String value) =>
      RegExp(r'\{[A-Za-z0-9_]+\}').hasMatch(value);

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

  group('UI Copy Governance & Visual Hygiene Gate (copy-glossary.json)', () {
    test('1. 词典规范与禁词检查（含诊断域严格隔离与带理由白名单）', () {
      final preferred = (glossary['preferred'] as Map<String, dynamic>).map(
        (k, v) => MapEntry<String, List<String>>(
          k,
          (v as List<dynamic>).map((e) => e.toString()).toList(),
        ),
      );
      expect(
        preferred['写作'],
        containsAll(<String>['小说写作', '小说目录', '小说']),
        reason: 'copy-glossary.json 须锁定「写作」为首选术语并禁「小说写作/小说目录/小说」',
      );
      expect(
        preferred['扮演'],
        containsAll(<String>['沉浸游玩', '游玩']),
        reason: 'copy-glossary.json 须锁定「扮演」为首选术语并禁「沉浸游玩/游玩」',
      );
      expect(
        preferred['从本章扮演'],
        containsAll(<String>['从本章试戏', '从本章游玩']),
        reason: 'copy-glossary.json 须锁定「从本章扮演」为首选术语并禁「从本章试戏/从本章游玩」',
      );
      expect(
        preferred['极简'],
        containsAll(<String>['微缩点', '极简点']),
        reason: 'copy-glossary.json 须锁定「极简」为首选术语并禁「微缩点/极简点」',
      );
      expect(
        preferred['紧凑'],
        containsAll(<String>['紧凑块', '极简块']),
        reason: 'copy-glossary.json 须锁定「紧凑」为首选术语并禁「紧凑块/极简块」',
      );
      expect(
        preferred['标准'],
        contains('标准节点'),
        reason: 'copy-glossary.json 须锁定「标准」为首选术语并禁「标准节点」',
      );
      expect(
        preferred['详细'],
        contains('详情卡'),
        reason: 'copy-glossary.json 须锁定「详细」为首选术语并禁「详情卡」',
      );
      final forbidden = (glossary['forbidden'] as List<dynamic>)
          .map((e) => e.toString())
          .toList();
      final diagPrefixes =
          (glossary['diagnostic_scope_prefixes'] as List<dynamic>)
              .map((e) => e.toString())
              .toList();
      final diagTerms = (glossary['diagnostic_terms'] as List<dynamic>)
          .map((e) => e.toString())
          .toList();
      final keyAllowlists =
          (glossary['key_allowlists'] as Map<String, dynamic>? ??
                  const <String, dynamic>{})
              .map((k, v) => MapEntry<String, String>(k, v.toString()));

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

    test('2. 单点聚焦、单名品牌、禁 `·` 双概念拼盘与禁原生菜单手写快捷键', () {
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

      // 应用名称统一单点只叫 Yggdrasill，严禁中英双写
      expect(
        entries['appTitle'],
        equals('Yggdrasill'),
        reason: 'appTitle 必须严格为单名 Yggdrasill',
      );

      final violations = <String>[];
      final shortcutInMenu = RegExp(r'[（(]\s*(⌘|Ctrl\+|Alt\+|Shift\+)');

      for (final entry in entries.entries) {
        final key = entry.key;
        final val = entry.value;

        if (key.startsWith('menu') && shortcutInMenu.hasMatch(val)) {
          violations.add('$key: 原生菜单文案不得手写括号快捷键 -> $val');
        }

        // 禁止在非含占位符统计拼接词条中使用 `·` 双概念短标题/标语拼盘
        if (val.contains('·') && !hasPlaceholder(val)) {
          violations.add('$key: 禁止在静态标题/标签/标语中使用 `·` 拼盘 -> $val');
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
        reason: '发现 ${violations.length} 处单点聚焦/拼盘违规：\n${violations.join('\n')}',
      );
    });

    test('3. 标点、括号、中英空格、句末标点、单位与过时方位词检查', () {
      final forbiddenDirs = (glossary['forbidden_directions'] as List<dynamic>)
          .map((e) => e.toString())
          .toList();
      final suffixes =
          (glossary['single_point_key_suffixes'] as List<dynamic>)
              .map((e) => e.toString())
              .toList();

      final violations = <String>[];
      final badUnits = RegExp(r'\b(KiB|MiB)\b|磅');
      final hasCjk = RegExp(r'[\u4e00-\u9fff]');
      final nestedColon = RegExp(r'：[^。\n]*：');
      final nestedCnParen = RegExp(r'（[^）\n]*（');
      final nestedEnParen = RegExp(r'\([^)\n]*\(');
      final cjkBeforeAscii = RegExp(r'[\u4e00-\u9fff][A-Za-z0-9]');
      final asciiBeforeCjk = RegExp(r'[A-Za-z0-9][\u4e00-\u9fff]');
      final eraDateLiteral = RegExp(r'[\u4e00-\u9fff]{1,3}\d{3,4}年\d{2}月\d{2}日');
      final sentenceKeySuffixes = <String>[
        'Body',
        'Lead',
        'Desc',
        'Notice',
        'NoDiff',
        'Prompt',
        'Subtitle',
      ];

      for (final entry in entries.entries) {
        final key = entry.key;
        final val = entry.value;
        final plain = stripPlaceholders(val).trim();

        if (val.contains('“') || val.contains('”')) {
          violations.add('$key: 禁止使用弯引号 “”，应统一为「」 -> $val');
        }
        if (val.contains('！')) {
          violations.add('$key: 禁止使用感叹号 ！ -> $val');
        }
        if (val.contains('……') || val.contains('...')) {
          violations.add('$key: 禁止使用 …… 或 ...，应统一为单字符 … -> $val');
        }
        if (nestedColon.hasMatch(val)) {
          violations.add('$key: 禁止冒号套冒号 -> $val');
        }
        if (nestedCnParen.hasMatch(val) || nestedEnParen.hasMatch(val)) {
          violations.add('$key: 禁止括号套括号 -> $val');
        }
        if (hasCjk.hasMatch(val) && (val.contains('(') || val.contains(')'))) {
          violations.add('$key: 中文文案禁止混用英文半角括号 ()，应使用全角（） -> $val');
        }
        if (badUnits.hasMatch(val)) {
          violations.add('$key: 命中禁用单位（KiB/MiB/磅） -> $val');
        }
        for (final dir in forbiddenDirs) {
          if (val.contains(dir)) {
            violations.add('$key: 命中过时方位词「$dir」 -> $val');
          }
        }

        // 中英/中数间留 1 个半角空格（允许占位符、纪年日期字面量如「汉末0184年02月01日」）
        final spacingProbe = val
            .replaceAll(RegExp(r'\{[A-Za-z0-9_]+\}'), ' ')
            .replaceAll(eraDateLiteral, ' ');
        if (cjkBeforeAscii.hasMatch(spacingProbe) ||
            asciiBeforeCjk.hasMatch(spacingProbe)) {
          violations.add('$key: 中英或中数间缺少半角空格 -> $val');
        }

        // 短标签与简短空态不带尾句号；完整说明长句须带句末标点
        if (val.endsWith('。')) {
          final isShortOrLabel =
              suffixes.any((s) => key.endsWith(s)) ||
              key.startsWith('menu') ||
              (key.contains('Empty') && plain.runes.length <= 10) ||
              (plain.runes.length <= 10 &&
                  !sentenceKeySuffixes.any((s) => key.endsWith(s)));
          if (isShortOrLabel) {
            violations.add('$key: 短标签或简短空态不得带尾句号 -> $val');
          }
        } else {
          final isLongSentenceKey =
              (sentenceKeySuffixes.any((s) => key.endsWith(s)) ||
                  key.endsWith('Empty')) &&
              !key.endsWith('Subtitle') &&
              plain.runes.length > 16;
          if (isLongSentenceKey &&
              !val.endsWith('。') &&
              !val.endsWith('？') &&
              !val.endsWith('…')) {
            violations.add('$key: 完整长句缺少句末标点 -> $val');
          }
        }
      }

      expect(
        violations,
        isEmpty,
        reason: '发现 ${violations.length} 处标点/括号/空格/单位违规：\n${violations.join('\n')}',
      );
    });

    test('4. 0 废弃死 key（app_zh.arb 每个非 @ key 均在生产代码被引用）', () {
      final prodFiles = Directory('lib')
          .listSync(recursive: true)
          .whereType<File>()
          .where((f) {
            final norm = f.path.replaceAll('\\', '/');
            return norm.endsWith('.dart') &&
                !norm.startsWith('lib/l10n/') &&
                !norm.startsWith('lib/bridge/generated/');
          })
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

    test('5. 生产源码卫生：0 硬编码中文、0 应用内 YggBrandMark、0 残余 Material Icons.*', () {
      final cjk = RegExp(r'[\u4e00-\u9fff]');
      final materialIcons = RegExp(r'\b(?:Icons|CupertinoIcons)\s*\.');
      final brandMark = RegExp(r'\bYggBrandMark\b|ygg_brand_mark');

      expect(
        File('lib/theme/ygg_brand_mark.dart').existsSync(),
        isFalse,
        reason: '应用内品牌图标文件 lib/theme/ygg_brand_mark.dart 必须已删除',
      );

      final allLibFiles = Directory('lib')
          .listSync(recursive: true)
          .whereType<File>()
          .where((f) {
            final norm = f.path.replaceAll('\\', '/');
            return norm.endsWith('.dart') &&
                !norm.startsWith('lib/l10n/') &&
                !norm.startsWith('lib/bridge/generated/');
          })
          .toList();

      final brandHits = <String>[];
      final materialIconHits = <String>[];

      for (final file in allLibFiles) {
        final content = file.readAsStringSync();
        final withoutBlockComments = content.replaceAllMapped(
          RegExp(r'/\*[\s\S]*?\*/'),
          (m) => m.group(0)!.replaceAll(RegExp(r'[^\n]'), ''),
        );
        final withoutComments = withoutBlockComments.replaceAll(
          RegExp(r'//[^\n]*'),
          '',
        );
        final lines = withoutComments.split('\n');
        for (var i = 0; i < lines.length; i++) {
          final codeOnly = lines[i];
          if (brandMark.hasMatch(codeOnly)) {
            brandHits.add('${file.path}:${i + 1}: ${codeOnly.trim()}');
          }
        }
        for (final match in materialIcons.allMatches(withoutComments)) {
          final lineNo =
              '\n'.allMatches(withoutComments.substring(0, match.start)).length +
              1;
          final excerpt = withoutComments
              .substring(
                match.start,
                (match.end + 40).clamp(0, withoutComments.length),
              )
              .replaceAll(RegExp(r'\s+'), ' ')
              .trim();
          materialIconHits.add('${file.path}:$lineNo: $excerpt');
        }
      }

      expect(
        brandHits,
        isEmpty,
        reason: '发现 ${brandHits.length} 处应用内 YggBrandMark 引用：\n${brandHits.join('\n')}',
      );
      expect(
        materialIconHits,
        isEmpty,
        reason:
            '发现 ${materialIconHits.length} 处残余 Material Icons.* 引用：\n${materialIconHits.join('\n')}',
      );

      final cjkHits = <String>[];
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
        final withoutBlockComments = content.replaceAll(
          RegExp(r'/\*[\s\S]*?\*/'),
          '',
        );
        final lines = withoutBlockComments.split('\n');
        for (var i = 0; i < lines.length; i++) {
          final codeOnly = lines[i].replaceFirst(RegExp(r'//.*$'), '');
          if (cjk.hasMatch(codeOnly)) {
            cjkHits.add('${file.path}:${i + 1}: ${codeOnly.trim()}');
          }
        }
      }

      expect(
        cjkHits,
        isEmpty,
        reason: '发现 ${cjkHits.length} 处生产 UI 非注释硬编码中文：\n${cjkHits.join('\n')}',
      );
    });

    test('6. Rust 生产字符串字面量不含废弃黑话与旧称', () {
      final rustTargets = <String>[
        'rust/src/storage/mod.rs',
        'rust/src/workspace/mod.rs',
        'rust/src/cli_agent/mod.rs',
      ];
      final bannedTerms = <String>['热生长', '克制温润', 'CLI 握手失败', '本地项目 ·'];
      final stringLiteral = RegExp(r'"(?:[^"\\]|\\.)*"');
      final violations = <String>[];

      for (final path in rustTargets) {
        final file = File(path);
        expect(file.existsSync(), isTrue, reason: '缺少 $path');
        final content = file.readAsStringSync();
        final withoutBlockComments = content.replaceAllMapped(
          RegExp(r'/\*[\s\S]*?\*/'),
          (m) => m.group(0)!.replaceAll(RegExp(r'[^\n]'), ''),
        );
        final lines = withoutBlockComments.split('\n');
        for (var i = 0; i < lines.length; i++) {
          final codeLine = lines[i].replaceFirst(RegExp(r'//.*$'), '');
          for (final match in stringLiteral.allMatches(codeLine)) {
            final literal = match.group(0)!;
            for (final term in bannedTerms) {
              if (literal.contains(term)) {
                violations.add('$path:${i + 1}: 命中「$term」 -> ${literal.trim()}');
              }
            }
          }
        }
      }

      expect(
        violations,
        isEmpty,
        reason: '发现 ${violations.length} 处 Rust 生产字符串字面量违规：\n${violations.join('\n')}',
      );
    });

    test('7. English ARB (app_en.arb) 与 app_zh.arb 1:1 对齐及英文文案治理', () {
      expect(
        enArbRaw['@@locale'],
        equals('en'),
        reason: 'app_en.arb 必须声明 "@@locale": "en"',
      );

      final zhKeys = entries.keys.toSet();
      final enKeys = enEntries.keys.toSet();
      final missingInEn = zhKeys.difference(enKeys).toList()..sort();
      final extraInEn = enKeys.difference(zhKeys).toList()..sort();
      expect(
        missingInEn,
        isEmpty,
        reason: 'app_en.arb 缺少词条键：${missingInEn.join(', ')}',
      );
      expect(
        extraInEn,
        isEmpty,
        reason: 'app_en.arb 存在多余词条键：${extraInEn.join(', ')}',
      );

      final placeholderRe = RegExp(r'\{([A-Za-z0-9_]+)\}');
      final phMismatches = <String>[];
      for (final key in zhKeys.intersection(enKeys)) {
        final zhPh = placeholderRe
            .allMatches(entries[key]!)
            .map((m) => m.group(1)!)
            .toSet();
        final enPh = placeholderRe
            .allMatches(enEntries[key]!)
            .map((m) => m.group(1)!)
            .toSet();
        if (zhPh.length != enPh.length || !zhPh.containsAll(enPh)) {
          phMismatches.add('$key: zh=$zhPh vs en=$enPh');
        }
      }
      expect(
        phMismatches,
        isEmpty,
        reason: 'app_en.arb 占位符不匹配：\n${phMismatches.join('\n')}',
      );

      expect(
        enEntries['appTitle'],
        equals('Yggdrasill'),
        reason: 'app_en.arb 的 appTitle 必须严格为 Yggdrasill',
      );
      expect(
        enEntries['settingsLanguageZh'],
        equals('简体中文'),
        reason: 'settingsLanguageZh 必须保留母语自称「简体中文」',
      );

      final enGlossary =
          glossary['en'] as Map<String, dynamic>? ?? const <String, dynamic>{};
      final enPreferred =
          (enGlossary['preferred'] as Map<String, dynamic>? ??
                  const <String, dynamic>{})
              .map(
                (k, v) => MapEntry<String, List<String>>(
                  k,
                  (v as List<dynamic>).map((e) => e.toString()).toList(),
                ),
              );
      final enForbidden =
          (enGlossary['forbidden'] as List<dynamic>? ?? const <dynamic>[])
              .map((e) => e.toString())
              .toList();
      final enKeyAllowlists =
          (enGlossary['key_allowlists'] as Map<String, dynamic>? ??
                  const <String, dynamic>{})
              .map((k, v) => MapEntry<String, String>(k, v.toString()));

      for (final allow in enKeyAllowlists.entries) {
        expect(
          allow.value.trim().isNotEmpty,
          isTrue,
          reason: 'en.key_allowlists.${allow.key} 必须写明理由',
        );
      }

      final cjk = RegExp(r'[\u4e00-\u9fff]');
      final shortcutInMenu = RegExp(r'[（(]\s*(⌘|Ctrl\+|Alt\+|Shift\+)');
      final badUnits = RegExp(r'\b(KiB|MiB)\b');
      final violations = <String>[];

      for (final entry in enEntries.entries) {
        final key = entry.key;
        final val = entry.value;
        final allowlisted = enKeyAllowlists.containsKey(key);
        final visibleVal = stripPlaceholders(val);

        if (key != 'settingsLanguageZh' && cjk.hasMatch(val)) {
          violations.add('$key: 英文词条残留中文字符 -> $val');
        }
        if (key.startsWith('menu') && shortcutInMenu.hasMatch(val)) {
          violations.add('$key: 原生菜单英文文案不得手写括号快捷键 -> $val');
        }
        if (val.contains('·') && !hasPlaceholder(val)) {
          violations.add('$key: 静态英文标题/标签禁止使用 `·` 拼盘 -> $val');
        }
        if (val.contains('...')) {
          violations.add('$key: 英文省略号须统一使用单字符 …（禁用 ...） -> $val');
        }
        if (val.contains('!')) {
          violations.add('$key: 英文界面文案禁用感叹号 ! -> $val');
        }
        if (badUnits.hasMatch(val)) {
          violations.add('$key: 英文界面文案命中禁用单位 KiB/MiB -> $val');
        }

        if (!allowlisted) {
          for (final pref in enPreferred.entries) {
            for (final bad in pref.value) {
              if (containsTerm(visibleVal, bad)) {
                violations.add(
                  '$key: 命中英文废弃同义词「$bad」（应改用「${pref.key}」） -> $val',
                );
              }
            }
          }
          for (final bad in enForbidden) {
            if (containsTerm(visibleVal, bad)) {
              violations.add('$key: 命中英文禁词「$bad」 -> $val');
            }
          }
        }
      }

      expect(
        violations,
        isEmpty,
        reason: '发现 ${violations.length} 处英文文案违规：\n${violations.join('\n')}',
      );
    });
  });
}
