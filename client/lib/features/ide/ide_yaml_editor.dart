import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../l10n/app_localizations.dart';
import '../../models/ide_models.dart';
import '../../theme/ygg_tokens.dart';

/// 定制「温润编辑部」Yggdrasill YAML 语法高亮 TextEditingController（纯 Dart 零 WebView）。
class YggYamlTextController extends TextEditingController {
  YggYamlTextController({
    super.text,
    this.knownSymbolTokens = const <String>{},
  });

  Set<String> knownSymbolTokens;

  static final RegExp _keyValueRe = RegExp(
    r'^(\s*(?:-\s+)?)([^#:\r\n]+?)(:)(\s*)(.*)$',
  );
  static final RegExp _listItemRe = RegExp(r'^(\s*)(-)(\s+)(.*)$');
  static final RegExp _numOrBoolRe = RegExp(
    r'^(?:true|false|null|~|-?\d+(?:\.\d+)?)$',
  );
  static final RegExp _tokenSplitRe = RegExp(r'([,\[\]\{\}\s]+)');

  @override
  TextSpan buildTextSpan({
    required BuildContext context,
    TextStyle? style,
    required bool withComposing,
  }) {
    final tokens = context.yggTokens;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final baseStyle =
        style ??
        TextStyle(
          fontFamily: 'Menlo',
          fontFamilyFallback: kYggMonoFontFallback,
          fontSize: 13.5,
          height: 1.62,
          color: tokens.inkPrimary,
        );

    final keyStyle = baseStyle.copyWith(
      color: isDark ? const Color(0xFF7CC0A3) : tokens.accentForest,
      fontWeight: FontWeight.w600,
    );
    final punctStyle = baseStyle.copyWith(color: tokens.inkTertiary);
    final numberStyle = baseStyle.copyWith(
      color: isDark ? const Color(0xFFDDA85B) : tokens.accentAmber,
      fontWeight: FontWeight.w500,
    );
    final commentStyle = baseStyle.copyWith(
      color: tokens.inkTertiary,
      fontStyle: FontStyle.italic,
    );
    final refStyle = baseStyle.copyWith(
      color: isDark ? const Color(0xFF8EBAD6) : tokens.semanticInfo,
      decoration: TextDecoration.underline,
      decorationStyle: TextDecorationStyle.dotted,
      decorationColor: (isDark ? const Color(0xFF8EBAD6) : tokens.semanticInfo)
          .withValues(alpha: 0.55),
    );

    final lines = text.split('\n');
    final spans = <InlineSpan>[];

    for (var i = 0; i < lines.length; i++) {
      final line = lines[i];
      if (i > 0) spans.add(TextSpan(text: '\n', style: baseStyle));

      final trimmed = line.trimLeft();
      if (trimmed.startsWith('#')) {
        spans.add(TextSpan(text: line, style: commentStyle));
        continue;
      }

      // 分离行尾注释（忽略引号内部 #）
      final commentIdx = _findInlineCommentIndex(line);
      final codePart = commentIdx >= 0 ? line.substring(0, commentIdx) : line;
      final commentPart = commentIdx >= 0 ? line.substring(commentIdx) : '';

      final kv = _keyValueRe.firstMatch(codePart);
      if (kv != null && !_startsWithQuote(kv.group(2)!)) {
        final lead = kv.group(1)!;
        final keyText = kv.group(2)!;
        final colon = kv.group(3)!;
        final space = kv.group(4)!;
        final valueText = kv.group(5)!;

        if (lead.isNotEmpty) {
          spans.add(TextSpan(text: lead, style: punctStyle));
        }
        spans.add(TextSpan(text: keyText, style: keyStyle));
        spans.add(TextSpan(text: colon, style: punctStyle));
        if (space.isNotEmpty) {
          spans.add(TextSpan(text: space, style: baseStyle));
        }
        if (valueText.isNotEmpty) {
          _appendValueSpans(
            spans,
            valueText,
            baseStyle: baseStyle,
            punctStyle: punctStyle,
            numberStyle: numberStyle,
            refStyle: refStyle,
          );
        }
      } else {
        final li = _listItemRe.firstMatch(codePart);
        if (li != null) {
          spans.add(TextSpan(text: li.group(1)!, style: baseStyle));
          spans.add(TextSpan(text: li.group(2)!, style: punctStyle));
          spans.add(TextSpan(text: li.group(3)!, style: baseStyle));
          _appendValueSpans(
            spans,
            li.group(4)!,
            baseStyle: baseStyle,
            punctStyle: punctStyle,
            numberStyle: numberStyle,
            refStyle: refStyle,
          );
        } else {
          _appendValueSpans(
            spans,
            codePart,
            baseStyle: baseStyle,
            punctStyle: punctStyle,
            numberStyle: numberStyle,
            refStyle: refStyle,
          );
        }
      }

      if (commentPart.isNotEmpty) {
        spans.add(TextSpan(text: commentPart, style: commentStyle));
      }
    }

    return TextSpan(style: baseStyle, children: spans);
  }

  void _appendValueSpans(
    List<InlineSpan> spans,
    String valueText, {
    required TextStyle baseStyle,
    required TextStyle punctStyle,
    required TextStyle numberStyle,
    required TextStyle refStyle,
  }) {
    final trimmed = valueText.trim();
    if (_numOrBoolRe.hasMatch(trimmed)) {
      spans.add(TextSpan(text: valueText, style: numberStyle));
      return;
    }
    var cursor = 0;
    for (final m in _tokenSplitRe.allMatches(valueText)) {
      if (m.start > cursor) {
        final seg = valueText.substring(cursor, m.start);
        spans.add(
          TextSpan(
            text: seg,
            style: _styleForAtom(seg, baseStyle, numberStyle, refStyle),
          ),
        );
      }
      spans.add(TextSpan(text: m.group(0)!, style: punctStyle));
      cursor = m.end;
    }
    if (cursor < valueText.length) {
      final tail = valueText.substring(cursor);
      spans.add(
        TextSpan(
          text: tail,
          style: _styleForAtom(tail, baseStyle, numberStyle, refStyle),
        ),
      );
    }
  }

  TextStyle _styleForAtom(
    String raw,
    TextStyle baseStyle,
    TextStyle numberStyle,
    TextStyle refStyle,
  ) {
    final clean = raw.replaceAll('"', '').replaceAll("'", '');
    if (_numOrBoolRe.hasMatch(clean)) return numberStyle;
    if (knownSymbolTokens.isNotEmpty && knownSymbolTokens.contains(clean)) {
      return refStyle;
    }
    return baseStyle;
  }

  bool _startsWithQuote(String s) {
    final t = s.trimLeft();
    return t.startsWith('"') || t.startsWith("'");
  }

  int _findInlineCommentIndex(String line) {
    var inSingle = false;
    var inDouble = false;
    for (var i = 0; i < line.length; i++) {
      final ch = line[i];
      if (ch == "'" && !inDouble) {
        inSingle = !inSingle;
      } else if (ch == '"' && !inSingle) {
        inDouble = !inDouble;
      } else if (ch == '#' && !inSingle && !inDouble) {
        if (i == 0 || line[i - 1] == ' ' || line[i - 1] == '\t') {
          return i;
        }
      }
    }
    return -1;
  }
}

/// 计算 YAML 文本中可折叠的缩进块区间（1-based 起始行 -> 1-based 结束行）。
Map<int, int> computeYamlFoldRanges(String text) {
  final lines = text.split('\n');
  final ranges = <int, int>{};

  int indentOf(String line) {
    var count = 0;
    while (count < line.length && line[count] == ' ') {
      count++;
    }
    return count;
  }

  for (var i = 0; i < lines.length; i++) {
    final trimmed = lines[i].trim();
    if (trimmed.isEmpty || trimmed.startsWith('#')) continue;
    final baseIndent = indentOf(lines[i]);
    // 仅允许顶层或二级块（indent <= 4）参与折叠
    if (baseIndent > 4) continue;
    var lastChild = i;
    for (var j = i + 1; j < lines.length; j++) {
      final t = lines[j].trim();
      if (t.isEmpty) continue;
      final nextIndent = indentOf(lines[j]);
      if (nextIndent > baseIndent) {
        lastChild = j;
      } else {
        break;
      }
    }
    if (lastChild > i) {
      ranges[i + 1] = lastChild + 1;
    }
  }
  return ranges;
}

/// 根据当前折叠的块起始行，计算所有仍应显示的 1-based 真实行号列表（确保左侧行号槽与折叠预览逐行严格对齐）。
List<int> computeVisibleYamlLineNumbers(
  int totalLines,
  Map<int, int> foldRanges,
  Set<int> foldedStartLines,
) {
  if (totalLines <= 0) return const <int>[];
  if (foldedStartLines.isEmpty) {
    return List<int>.generate(totalLines, (int i) => i + 1);
  }
  final visible = <int>[];
  var lineNo = 1;
  while (lineNo <= totalLines) {
    visible.add(lineNo);
    final endLine = foldRanges[lineNo];
    if (foldedStartLines.contains(lineNo) &&
        endLine != null &&
        endLine > lineNo) {
      lineNo = endLine + 1;
    } else {
      lineNo++;
    }
  }
  return visible;
}

/// 纯 Dart 原生专精 Yggdrasill YAML 编辑器：
/// 行号槽、块折叠、软换行、语法高亮、实时诊断标红与悬停提示、引用自动补全与 F12 / Cmd+Click 跳转定义。
class IdeYamlEditor extends StatefulWidget {
  const IdeYamlEditor({
    super.key,
    required this.filePath,
    required this.controller,
    required this.scrollController,
    required this.diagnostics,
    required this.symbols,
    required this.references,
    required this.softWrap,
    required this.onChanged,
    required this.onSaveShortcut,
    required this.onJumpToSymbol,
    this.highlightedLine,
  });

  final String filePath;
  final YggYamlTextController controller;
  final ScrollController scrollController;
  final List<IdeDiagnostic> diagnostics;
  final List<IdeSymbol> symbols;
  final List<IdeReference> references;
  final bool softWrap;
  final ValueChanged<String> onChanged;
  final VoidCallback onSaveShortcut;
  final void Function(String targetFile, int targetLine) onJumpToSymbol;
  final int? highlightedLine;

  @override
  State<IdeYamlEditor> createState() => _IdeYamlEditorState();
}

class _IdeYamlEditorState extends State<IdeYamlEditor> {
  final FocusNode _editorFocus = FocusNode();
  final Set<int> _foldedStartLines = <int>{};
  bool _showCompletion = false;
  List<IdeSymbol> _completionItems = const <IdeSymbol>[];
  int _completionIndex = 0;
  int _cursorLine = 1;

  static const double _lineHeightPx = 22.0;

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_onControllerTick);
    _syncCursorLine();
  }

  @override
  void didUpdateWidget(covariant IdeYamlEditor oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller.removeListener(_onControllerTick);
      widget.controller.addListener(_onControllerTick);
      _foldedStartLines.clear();
      _showCompletion = false;
      _syncCursorLine();
    }
    if (widget.highlightedLine != null &&
        widget.highlightedLine != oldWidget.highlightedLine) {
      _scrollToLine(widget.highlightedLine!);
    }
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onControllerTick);
    _editorFocus.dispose();
    super.dispose();
  }

  void _onControllerTick() {
    _syncCursorLine();
  }

  void _syncCursorLine() {
    final sel = widget.controller.selection;
    final offset = sel.isValid
        ? sel.baseOffset.clamp(0, widget.controller.text.length)
        : 0;
    final before = widget.controller.text.substring(0, offset);
    final line = '\n'.allMatches(before).length + 1;
    if (line != _cursorLine && mounted) {
      setState(() => _cursorLine = line);
    }
  }

  void _scrollToLine(int line) {
    if (!widget.scrollController.hasClients) return;
    final targetOffset = math.max(0.0, (line - 3) * _lineHeightPx);
    widget.scrollController.animateTo(
      targetOffset.clamp(0.0, widget.scrollController.position.maxScrollExtent),
      duration: const Duration(milliseconds: 180),
      curve: Curves.easeOutCubic,
    );
  }

  String _tokenUnderCursor() {
    final text = widget.controller.text;
    final sel = widget.controller.selection;
    if (!sel.isValid || text.isEmpty) return '';
    final pos = sel.baseOffset.clamp(0, text.length);
    final sep = RegExp(r'[\s,:\[\]\{\}"' "'" r'\r\n]');
    var start = pos;
    while (start > 0 && !sep.hasMatch(text[start - 1])) {
      start--;
    }
    var end = pos;
    while (end < text.length && !sep.hasMatch(text[end])) {
      end++;
    }
    return text.substring(start, end).trim();
  }

  String _currentLineKeyPrefix() {
    final text = widget.controller.text;
    final sel = widget.controller.selection;
    if (!sel.isValid || text.isEmpty) return '';
    final pos = sel.baseOffset.clamp(0, text.length);
    final lineStart = text.lastIndexOf('\n', math.max(0, pos - 1)) + 1;
    final lineEnd = text.indexOf('\n', pos);
    final line = text.substring(lineStart, lineEnd < 0 ? text.length : lineEnd);
    final colon = line.indexOf(':');
    if (colon < 0) return '';
    return line.substring(0, colon).replaceFirst(RegExp(r'^\s*-\s*'), '').trim();
  }

  void _triggerAutocomplete() {
    final token = _tokenUnderCursor().toLowerCase();
    final keyName = _currentLineKeyPrefix();
    final pref = YggIdeSchema.inferCompletionPreference(keyName);
    final preferredType = pref.type;
    final preferredLibrary = pref.library;

    final scored = <(IdeSymbol, int)>[];
    for (final sym in widget.symbols) {
      var score = 10;
      if (preferredType != null && sym.type == preferredType) score += 40;
      if (preferredLibrary != null && sym.library == preferredLibrary) {
        score += 30;
      }
      if (token.isNotEmpty) {
        final hay = '${sym.shortId} ${sym.name} ${sym.id}'.toLowerCase();
        if (hay.startsWith(token)) {
          score += 80;
        } else if (hay.contains(token)) {
          score += 45;
        } else {
          continue;
        }
      }
      scored.add((sym, score));
    }
    scored.sort((a, b) => b.$2.compareTo(a.$2));
    setState(() {
      _completionItems = scored.take(12).map((e) => e.$1).toList();
      _completionIndex = 0;
      _showCompletion = true;
    });
  }

  void _acceptCompletion(IdeSymbol sym) {
    final text = widget.controller.text;
    final sel = widget.controller.selection;
    final pos = sel.isValid ? sel.baseOffset.clamp(0, text.length) : text.length;
    final sep = RegExp(r'[\s,:\[\]\{\}"' "'" r'\r\n]');
    var start = pos;
    while (start > 0 && !sep.hasMatch(text[start - 1])) {
      start--;
    }
    final insertText = sym.shortId;
    final nextText = text.replaceRange(start, pos, insertText);
    widget.controller.value = TextEditingValue(
      text: nextText,
      selection: TextSelection.collapsed(offset: start + insertText.length),
    );
    widget.onChanged(nextText);
    setState(() => _showCompletion = false);
    _editorFocus.requestFocus();
  }

  void _triggerGotoDefinition() {
    final l10n = AppLocalizations.of(context)!;
    final token = _tokenUnderCursor();
    if (token.isEmpty) return;

    // 优先在当前文件引用表中精确匹配
    for (final ref in widget.references) {
      if (ref.sourceFile == widget.filePath &&
          (ref.targetShortId == token ||
              ref.targetId == token ||
              ref.targetKey == token) &&
          ref.targetFile.isNotEmpty) {
        widget.onJumpToSymbol(ref.targetFile, ref.targetLine);
        return;
      }
    }
    for (final sym in widget.symbols) {
      if (sym.shortId == token || sym.id == token || sym.name == token) {
        if (sym.file.isNotEmpty) {
          widget.onJumpToSymbol(sym.file, sym.line);
          return;
        }
      }
    }
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(l10n.ideGotoDefNotFound(token))),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final lines = widget.controller.text.split('\n');
    final foldRanges = computeYamlFoldRanges(widget.controller.text);
    final visibleLineNumbers = computeVisibleYamlLineNumbers(
      lines.length,
      foldRanges,
      _foldedStartLines,
    );

    // 诊断按行聚合
    final diagByLine = <int, List<IdeDiagnostic>>{};
    for (final d in widget.diagnostics) {
      diagByLine.putIfAbsent(d.line, () => <IdeDiagnostic>[]).add(d);
    }
    final activeLineDiags = diagByLine[_cursorLine] ?? const <IdeDiagnostic>[];

    // 折叠状态下隐藏块统计（使用去重可见行差值，避免嵌套折叠重复计数）
    final hiddenLineCount = lines.length - visibleLineNumbers.length;

    final codeTextStyle = TextStyle(
      fontFamily: 'Menlo',
      fontFamilyFallback: kYggMonoFontFallback,
      fontSize: 13.5,
      height: _lineHeightPx / 13.5,
      color: tokens.inkPrimary,
    );

    final editorField = TextField(
      key: const Key('ide-yaml-textfield'),
      controller: widget.controller,
      focusNode: _editorFocus,
      maxLines: null,
      keyboardType: TextInputType.multiline,
      style: codeTextStyle,
      onChanged: (String value) {
        widget.onChanged(value);
        if (_showCompletion) {
          _triggerAutocomplete();
        }
      },
      decoration: const InputDecoration(
        border: InputBorder.none,
        enabledBorder: InputBorder.none,
        focusedBorder: InputBorder.none,
        contentPadding: EdgeInsets.fromLTRB(10, 10, 16, 48),
        isDense: true,
      ),
    );

    return Focus(
      onKeyEvent: (FocusNode node, KeyEvent event) {
        if (event is! KeyDownEvent) return KeyEventResult.ignored;
        final isMeta = HardwareKeyboard.instance.isMetaPressed;
        final isCtrl = HardwareKeyboard.instance.isControlPressed;

        if (_showCompletion) {
          if (event.logicalKey == LogicalKeyboardKey.escape) {
            setState(() => _showCompletion = false);
            return KeyEventResult.handled;
          }
          if (event.logicalKey == LogicalKeyboardKey.arrowDown &&
              _completionItems.isNotEmpty) {
            setState(() {
              _completionIndex =
                  (_completionIndex + 1) % _completionItems.length;
            });
            return KeyEventResult.handled;
          }
          if (event.logicalKey == LogicalKeyboardKey.arrowUp &&
              _completionItems.isNotEmpty) {
            setState(() {
              _completionIndex =
                  (_completionIndex - 1 + _completionItems.length) %
                  _completionItems.length;
            });
            return KeyEventResult.handled;
          }
          if (event.logicalKey == LogicalKeyboardKey.enter &&
              _completionItems.isNotEmpty) {
            _acceptCompletion(_completionItems[_completionIndex]);
            return KeyEventResult.handled;
          }
        }

        if ((isCtrl && event.logicalKey == LogicalKeyboardKey.space)) {
          _triggerAutocomplete();
          return KeyEventResult.handled;
        }
        if (event.logicalKey == LogicalKeyboardKey.f12) {
          _triggerGotoDefinition();
          return KeyEventResult.handled;
        }
        if ((isMeta || isCtrl) && event.logicalKey == LogicalKeyboardKey.keyS) {
          widget.onSaveShortcut();
          return KeyEventResult.handled;
        }
        return KeyEventResult.ignored;
      },
      child: Container(
        key: const Key('ide-yaml-editor'),
        color: tokens.surface,
        child: Stack(
          children: <Widget>[
            Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                // 轻量语义辅助条（当前行诊断悬停提示 + 快捷补全/跳转定义/折叠摘要）
                Container(
                  height: 30,
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  decoration: BoxDecoration(
                    color: tokens.canvas,
                    border: Border(
                      bottom: BorderSide(color: tokens.borderSubtle),
                    ),
                  ),
                  child: Row(
                    children: <Widget>[
                      Text(
                        'Ln $_cursorLine · ${lines.length}L',
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          fontFamily: 'Menlo',
                          fontFamilyFallback: kYggMonoFontFallback,
                          color: tokens.inkTertiary,
                        ),
                      ),
                      if (hiddenLineCount > 0) ...<Widget>[
                        const SizedBox(width: 10),
                        InkWell(
                          key: const Key('ide-yaml-unfold-all'),
                          onTap: () =>
                              setState(() => _foldedStartLines.clear()),
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 7,
                              vertical: 1.5,
                            ),
                            decoration: BoxDecoration(
                              color: tokens.accentAmberSoft,
                              borderRadius: BorderRadius.circular(YggRadii.sm),
                            ),
                            child: Text(
                              l10n.ideFoldLinesIndicator(hiddenLineCount),
                              style: Theme.of(context).textTheme.labelSmall
                                  ?.copyWith(
                                    color: tokens.accentAmber,
                                    fontSize: 10.5,
                                  ),
                            ),
                          ),
                        ),
                      ],
                      const SizedBox(width: 12),
                      if (activeLineDiags.isNotEmpty)
                        Expanded(
                          child: Row(
                            children: <Widget>[
                              Icon(
                                activeLineDiags.first.severity == 'error'
                                    ? Icons.error_outline_rounded
                                    : Icons.info_outline_rounded,
                                size: 13,
                                color: activeLineDiags.first.severity == 'error'
                                    ? tokens.semanticError
                                    : tokens.semanticWarning,
                              ),
                              const SizedBox(width: 5),
                              Expanded(
                                child: Text(
                                  '[${activeLineDiags.first.rule}] ${activeLineDiags.first.message}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: Theme.of(context).textTheme.labelSmall
                                      ?.copyWith(
                                        color:
                                            activeLineDiags.first.severity ==
                                                'error'
                                            ? tokens.semanticError
                                            : tokens.semanticWarning,
                                      ),
                                ),
                              ),
                            ],
                          ),
                        )
                      else
                        const Spacer(),
                      TextButton.icon(
                        key: const Key('ide-yaml-autocomplete-btn'),
                        style: TextButton.styleFrom(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 2,
                          ),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        onPressed: _triggerAutocomplete,
                        icon: Icon(
                          Icons.auto_awesome_outlined,
                          size: 13,
                          color: tokens.accentForest,
                        ),
                        label: Text(
                          l10n.ideActionAutocomplete,
                          style: TextStyle(
                            fontSize: 11,
                            color: tokens.inkSecondary,
                          ),
                        ),
                      ),
                      const SizedBox(width: 4),
                      TextButton.icon(
                        key: const Key('ide-yaml-gotodef-btn'),
                        style: TextButton.styleFrom(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 2,
                          ),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        onPressed: _triggerGotoDefinition,
                        icon: Icon(
                          Icons.subdirectory_arrow_right_rounded,
                          size: 13,
                          color: tokens.accentForest,
                        ),
                        label: Text(
                          '${l10n.ideActionGotoDef} (F12)',
                          style: TextStyle(
                            fontSize: 11,
                            color: tokens.inkSecondary,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                // 主编辑区域（行号槽 + 折叠控制 + 代码画布）
                Expanded(
                  child: Scrollbar(
                    controller: widget.scrollController,
                    thumbVisibility: true,
                    child: SingleChildScrollView(
                      controller: widget.scrollController,
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          // 行号与诊断/折叠槽
                          Container(
                            width: 66,
                            padding: const EdgeInsets.only(top: 10, bottom: 48),
                            decoration: BoxDecoration(
                              color: tokens.canvas,
                              border: Border(
                                right: BorderSide(color: tokens.borderSubtle),
                              ),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: visibleLineNumbers.map((int lineNo) {
                                final lineDiags = diagByLine[lineNo];
                                final hasError =
                                    lineDiags?.any(
                                      (d) => d.severity == 'error',
                                    ) ??
                                    false;
                                final hasHint = lineDiags != null && !hasError;
                                final isFoldStart = foldRanges.containsKey(
                                  lineNo,
                                );
                                final isFolded = _foldedStartLines.contains(
                                  lineNo,
                                );
                                final isHighlighted =
                                    widget.highlightedLine == lineNo ||
                                    _cursorLine == lineNo;

                                final rowBg = hasError
                                    ? (isDark
                                          ? const Color(0x30D97A73)
                                          : const Color(0x1E9E3E37))
                                    : hasHint
                                    ? (isDark
                                          ? const Color(0x28D6A45A)
                                          : const Color(0x1AB07B32))
                                    : isHighlighted
                                    ? tokens.accentForestSoft
                                    : Colors.transparent;

                                Widget row = Container(
                                  key: Key('ide-gutter-line-$lineNo'),
                                  height: _lineHeightPx,
                                  color: rowBg,
                                  padding: const EdgeInsets.only(
                                    left: 4,
                                    right: 4,
                                  ),
                                  child: Row(
                                    children: <Widget>[
                                      SizedBox(
                                        width: 10,
                                        child: hasError || hasHint
                                            ? Center(
                                                child: Container(
                                                  width: 6,
                                                  height: 6,
                                                  decoration: BoxDecoration(
                                                    color: hasError
                                                        ? tokens.semanticError
                                                        : tokens.accentAmber,
                                                    shape: BoxShape.circle,
                                                  ),
                                                ),
                                              )
                                            : null,
                                      ),
                                      Expanded(
                                        child: Text(
                                          '$lineNo',
                                          textAlign: TextAlign.right,
                                          style: TextStyle(
                                            fontFamily: 'Menlo',
                                            fontSize: 11,
                                            height: 1.2,
                                            color: hasError
                                                ? tokens.semanticError
                                                : isHighlighted
                                                ? tokens.inkPrimary
                                                : tokens.inkTertiary,
                                            fontWeight: isHighlighted
                                                ? FontWeight.w600
                                                : FontWeight.w400,
                                          ),
                                        ),
                                      ),
                                      SizedBox(
                                        width: 16,
                                        child: isFoldStart
                                            ? InkWell(
                                                key: Key(
                                                  'ide-fold-toggle-$lineNo',
                                                ),
                                                onTap: () {
                                                  setState(() {
                                                    if (isFolded) {
                                                      _foldedStartLines.remove(
                                                        lineNo,
                                                      );
                                                    } else {
                                                      _foldedStartLines.add(
                                                        lineNo,
                                                      );
                                                    }
                                                  });
                                                },
                                                child: Icon(
                                                  isFolded
                                                      ? Icons
                                                            .keyboard_arrow_right_rounded
                                                      : Icons
                                                            .keyboard_arrow_down_rounded,
                                                  size: 13,
                                                  color: tokens.inkTertiary,
                                                ),
                                              )
                                            : null,
                                      ),
                                    ],
                                  ),
                                );

                                if (lineDiags != null && lineDiags.isNotEmpty) {
                                  row = Tooltip(
                                    message: lineDiags
                                        .map((d) => '[${d.rule}] ${d.message}')
                                        .join('\n'),
                                    child: row,
                                  );
                                }
                                return row;
                              }).toList(),
                            ),
                          ),
                          // YAML 源码文本画布（支持软换行与 Cmd/Ctrl + 点击跳转定义）
                          Expanded(
                            child: GestureDetector(
                              behavior: HitTestBehavior.translucent,
                              onTapUp: (_) {
                                if (HardwareKeyboard.instance.isMetaPressed ||
                                    HardwareKeyboard
                                        .instance
                                        .isControlPressed) {
                                  WidgetsBinding.instance.addPostFrameCallback(
                                    (_) {
                                      if (mounted) _triggerGotoDefinition();
                                    },
                                  );
                                }
                              },
                              child: _foldedStartLines.isNotEmpty
                                  ? _buildFoldedReadPreview(
                                      context,
                                      l10n,
                                      tokens,
                                      lines,
                                      foldRanges,
                                      codeTextStyle,
                                    )
                                  : widget.softWrap
                                  ? editorField
                                  : SingleChildScrollView(
                                      scrollDirection: Axis.horizontal,
                                      child: SizedBox(
                                        width: math.max(
                                          960,
                                          lines.fold<int>(
                                                0,
                                                (m, l) => math.max(m, l.length),
                                              ) *
                                              11.0,
                                        ),
                                        child: editorField,
                                      ),
                                    ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
            // 语义引用自动补全浮窗
            if (_showCompletion)
              Positioned(
                top: 38,
                left: 84,
                child: Material(
                  color: Colors.transparent,
                  child: Container(
                    key: const Key('ide-yaml-autocomplete-popup'),
                    width: 360,
                    constraints: const BoxConstraints(maxHeight: 260),
                    decoration: BoxDecoration(
                      color: tokens.surface,
                      borderRadius: BorderRadius.circular(YggRadii.md),
                      border: Border.all(color: tokens.borderStrong),
                      boxShadow: <BoxShadow>[
                        BoxShadow(
                          color: Colors.black.withValues(alpha: 0.12),
                          blurRadius: 16,
                          offset: const Offset(0, 6),
                        ),
                      ],
                    ),
                    clipBehavior: Clip.antiAlias,
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 6,
                          ),
                          decoration: BoxDecoration(
                            color: tokens.surfaceElevated,
                            border: Border(
                              bottom: BorderSide(color: tokens.borderSubtle),
                            ),
                          ),
                          child: Row(
                            children: <Widget>[
                              Text(
                                l10n.ideAutocompleteTitle,
                                style: Theme.of(context).textTheme.labelSmall
                                    ?.copyWith(
                                      color: tokens.accentForest,
                                      fontWeight: FontWeight.w600,
                                    ),
                              ),
                              const Spacer(),
                              InkWell(
                                onTap: () =>
                                    setState(() => _showCompletion = false),
                                child: Icon(
                                  Icons.close_rounded,
                                  size: 14,
                                  color: tokens.inkTertiary,
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (_completionItems.isEmpty)
                          Padding(
                            padding: const EdgeInsets.all(14),
                            child: Text(
                              l10n.ideAutocompleteEmpty,
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          )
                        else
                          Flexible(
                            child: ListView.builder(
                              shrinkWrap: true,
                              itemCount: _completionItems.length,
                              itemBuilder: (BuildContext ctx, int idx) {
                                final sym = _completionItems[idx];
                                final sel = idx == _completionIndex;
                                return InkWell(
                                  key: Key('ide-completion-item-$idx'),
                                  onTap: () => _acceptCompletion(sym),
                                  child: Container(
                                    color: sel
                                        ? tokens.accentForestSoft
                                        : Colors.transparent,
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 10,
                                      vertical: 6,
                                    ),
                                    child: Row(
                                      children: <Widget>[
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            mainAxisSize: MainAxisSize.min,
                                            children: <Widget>[
                                              Text(
                                                sym.shortId,
                                                style: Theme.of(context)
                                                    .textTheme
                                                    .bodySmall
                                                    ?.copyWith(
                                                      fontWeight:
                                                          FontWeight.w600,
                                                      color: tokens.inkPrimary,
                                                    ),
                                              ),
                                              if (sym.name != sym.shortId)
                                                Text(
                                                  sym.name,
                                                  maxLines: 1,
                                                  overflow:
                                                      TextOverflow.ellipsis,
                                                  style: Theme.of(context)
                                                      .textTheme
                                                      .labelSmall
                                                      ?.copyWith(
                                                        color:
                                                            tokens.inkSecondary,
                                                      ),
                                                ),
                                            ],
                                          ),
                                        ),
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 6,
                                            vertical: 1.5,
                                          ),
                                          decoration: BoxDecoration(
                                            color: tokens.surfaceSubtle,
                                            borderRadius: BorderRadius.circular(
                                              4,
                                            ),
                                          ),
                                          child: Text(
                                            sym.type,
                                            style: Theme.of(context)
                                                .textTheme
                                                .labelSmall
                                                ?.copyWith(
                                                  fontSize: 10,
                                                  color: tokens.inkSecondary,
                                                ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                );
                              },
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  /// 启用行折叠时的无损视图：点击任意折叠胶囊即展开并恢复全文本编辑。
  Widget _buildFoldedReadPreview(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    List<String> lines,
    Map<int, int> foldRanges,
    TextStyle codeStyle,
  ) {
    final rows = <Widget>[];
    var i = 0;
    while (i < lines.length) {
      final lineNo = i + 1;
      final isFolded = _foldedStartLines.contains(lineNo);
      final endLine = foldRanges[lineNo];
      if (isFolded && endLine != null && endLine > lineNo) {
        final hidden = endLine - lineNo;
        rows.add(
          Container(
            height: _lineHeightPx,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            alignment: Alignment.centerLeft,
            child: Row(
              children: <Widget>[
                Flexible(
                  child: Text(
                    lines[i],
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: codeStyle.copyWith(
                      color: tokens.accentForest,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                InkWell(
                  onTap: () =>
                      setState(() => _foldedStartLines.remove(lineNo)),
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6,
                      vertical: 1,
                    ),
                    decoration: BoxDecoration(
                      color: tokens.accentAmberSoft,
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: Text(
                      '⋯ ${l10n.ideFoldLinesIndicator(hidden)}',
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        fontSize: 10.5,
                        color: tokens.accentAmber,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
        i = endLine;
      } else {
        rows.add(
          Container(
            height: _lineHeightPx,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            alignment: Alignment.centerLeft,
            child: Text(
              lines[i],
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: codeStyle,
            ),
          ),
        );
        i++;
      }
    }
    return Padding(
      padding: const EdgeInsets.only(top: 10, bottom: 48),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: rows,
      ),
    );
  }
}
