import 'dart:async';

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../l10n/app_localizations.dart';
import '../theme/ygg_icons.dart';
import '../theme/ygg_tokens.dart';

/// [YggMarkdownView] 的渲染模式。
enum YggMarkdownMode {
  /// AI 助手模式：支持标题、代码块、列表、引用、表格、分隔线及全部常用行内语法与作品内文件链接。
  agent,

  /// 文学叙事模式：面向扮演正文流，保留文学行高与段落间距，仅渲染分隔线、引用块与叙事行内标记。
  prose,
}

/// 校验并归一化作品内相对文件路径。
///
/// 若为外部 URL（如 `http://`、`https://`、`mailto:`）、绝对路径、空字符串或含 `..` 越界片段，
/// 一律返回 `null`。
String? normalizeSafeWorkspacePath(String rawTarget) {
  var target = rawTarget.trim();
  if (target.isEmpty) return null;
  if (target.startsWith('<') && target.endsWith('>') && target.length >= 2) {
    target = target.substring(1, target.length - 1).trim();
  }
  if (target.isEmpty ||
      target.contains('\u0000') ||
      target.contains('\n') ||
      target.contains('\r')) {
    return null;
  }
  if (target.startsWith('#')) return null;

  // 拒绝任意 URI scheme（含 http/https/mailto/file 等）与 Windows 盘符路径。
  if (RegExp(r'^[a-zA-Z][a-zA-Z0-9+.\-]*:').hasMatch(target)) {
    return null;
  }
  if (target.startsWith('/') || target.startsWith('\\')) {
    return null;
  }

  String normalized = target.replaceAll('\\', '/');
  while (normalized.startsWith('./')) {
    normalized = normalized.substring(2);
  }
  if (normalized.isEmpty) return null;

  // 仅对百分号编码片段做安全解码，避免 Dart Uri.decodeFull 在原生 UTF-8 中文路径上抛异常。
  final decoded = _decodePercentSequences(normalized);
  if (decoded == null ||
      decoded.contains('\u0000') ||
      decoded.startsWith('/') ||
      decoded.startsWith('\\') ||
      RegExp(r'^[a-zA-Z][a-zA-Z0-9+.\-]*:').hasMatch(decoded)) {
    return null;
  }

  final rawSegments = normalized.split('/');
  final decodedSegments = decoded.replaceAll('\\', '/').split('/');
  for (final seg in <String>[...rawSegments, ...decodedSegments]) {
    if (seg == '..') return null;
  }

  final cleanSegments = rawSegments
      .where((String seg) => seg.isNotEmpty && seg != '.')
      .toList(growable: false);
  if (cleanSegments.isEmpty) return null;
  return cleanSegments.join('/');
}

String? _decodePercentSequences(String input) {
  if (!input.contains('%')) return input;
  try {
    return input.replaceAllMapped(
      RegExp(r'(?:%[0-9A-Fa-f]{2})+'),
      (Match m) => Uri.decodeComponent(m.group(0)!),
    );
  } on ArgumentError {
    return null;
  }
}

/// 零依赖共享轻量 Markdown 渲染组件。
///
/// 全程基于原生 `Text.rich(TextSpan(...))`（绝不使用裸 `RichText`），确保自动注册外层
/// `SelectionArea` 跨块框选复制并兼容 `find.text` / `find.textContaining`；代码区与超宽表格
/// 仅持有独立释放的横向 `ScrollController`，绝不创建纵向滚动容器拦截鼠标滚轮。
class YggMarkdownView extends StatefulWidget {
  const YggMarkdownView({
    super.key,
    required this.text,
    this.mode = YggMarkdownMode.agent,
    this.baseStyle,
    this.paragraphSpacing,
    this.onOpenWorkspaceFile,
    this.trailingInlineSpan,
  });

  final String text;
  final YggMarkdownMode mode;
  final TextStyle? baseStyle;
  final double? paragraphSpacing;
  final ValueChanged<String>? onOpenWorkspaceFile;
  final InlineSpan? trailingInlineSpan;

  @override
  State<YggMarkdownView> createState() => _YggMarkdownViewState();
}

class _YggMarkdownViewState extends State<YggMarkdownView> {
  late List<_MdBlock> _blocks;
  final List<TapGestureRecognizer> _recognizers = <TapGestureRecognizer>[];
  final Map<int, TapGestureRecognizer> _linkRecognizerById =
      <int, TapGestureRecognizer>{};

  @override
  void initState() {
    super.initState();
    _rebuildParsedDocument();
  }

  @override
  void didUpdateWidget(covariant YggMarkdownView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.text != widget.text ||
        oldWidget.mode != widget.mode ||
        oldWidget.onOpenWorkspaceFile != widget.onOpenWorkspaceFile) {
      _rebuildParsedDocument();
    }
  }

  @override
  void dispose() {
    _disposeRecognizers();
    super.dispose();
  }

  void _disposeRecognizers() {
    for (final recognizer in _recognizers) {
      recognizer.dispose();
    }
    _recognizers.clear();
    _linkRecognizerById.clear();
  }

  void _rebuildParsedDocument() {
    _disposeRecognizers();
    int nextLinkId = 0;
    final parsed = _parseMarkdownBlocks(
      widget.text,
      mode: widget.mode,
      allocateLinkId: () => nextLinkId++,
    );
    _blocks = parsed;

    final onOpenFile = widget.onOpenWorkspaceFile;
    if (onOpenFile != null && widget.mode == YggMarkdownMode.agent) {
      for (final block in _blocks) {
        _bindLinksInBlock(block, onOpenFile);
      }
    }
  }

  void _bindLinksInBlock(_MdBlock block, ValueChanged<String> onOpenFile) {
    switch (block) {
      case _MdHeadingBlock(:final inlines):
      case _MdParagraphBlock(:final inlines):
      case _MdQuoteBlock(:final inlines):
        _bindLinksInInlines(inlines, onOpenFile);
      case _MdListItemBlock(:final inlines):
        _bindLinksInInlines(inlines, onOpenFile);
      case _MdTableBlock(:final headers, :final rows):
        for (final cell in headers) {
          _bindLinksInInlines(cell, onOpenFile);
        }
        for (final row in rows) {
          for (final cell in row) {
            _bindLinksInInlines(cell, onOpenFile);
          }
        }
      case _MdCodeBlock():
      case _MdDividerBlock():
        break;
    }
  }

  void _bindLinksInInlines(
    List<_MdInline> inlines,
    ValueChanged<String> onOpenFile,
  ) {
    for (final node in inlines) {
      if (node is _MdLinkInline) {
        final safePath = normalizeSafeWorkspacePath(node.target);
        if (safePath != null) {
          final recognizer = TapGestureRecognizer()
            ..onTap = () => onOpenFile(safePath);
          _recognizers.add(recognizer);
          _linkRecognizerById[node.id] = recognizer;
        }
        _bindLinksInInlines(node.children, onOpenFile);
      } else if (node is _MdStyledInline) {
        _bindLinksInInlines(node.children, onOpenFile);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_blocks.isEmpty) {
      if (widget.trailingInlineSpan != null) {
        final style = _resolveBaseStyle(context);
        return Text.rich(
          TextSpan(
            style: style,
            children: <InlineSpan>[widget.trailingInlineSpan!],
          ),
        );
      }
      return const SizedBox.shrink();
    }

    final tokens = context.yggTokens;
    final baseStyle = _resolveBaseStyle(context);
    final isProse = widget.mode == YggMarkdownMode.prose;
    final paragraphGap =
        widget.paragraphSpacing ??
        (isProse ? tokens.reading.paragraphSpacing : 8.0);
    final trailing = widget.trailingInlineSpan;

    // 单个普通段落时直接返回 Text.rich，减少多余 Column 层级。
    if (_blocks.length == 1 && _blocks.first is _MdParagraphBlock) {
      final para = _blocks.first as _MdParagraphBlock;
      return _buildRichText(
        context: context,
        inlines: para.inlines,
        style: baseStyle,
        tokens: tokens,
        trailing: trailing,
      );
    }

    final children = <Widget>[];
    for (var i = 0; i < _blocks.length; i++) {
      final block = _blocks[i];
      final isLast = i == _blocks.length - 1;
      final blockTrailing = isLast ? trailing : null;
      final next = isLast ? null : _blocks[i + 1];

      final double gap;
      if (isLast) {
        gap = 0;
      } else if (isProse) {
        gap = paragraphGap;
      } else if (block is _MdListItemBlock && next is _MdListItemBlock) {
        gap = 4.0;
      } else if (block is _MdHeadingBlock) {
        gap = 6.0;
      } else {
        gap = paragraphGap;
      }

      children.add(
        Padding(
          padding: EdgeInsets.only(bottom: gap),
          child: _buildBlock(
            context: context,
            block: block,
            baseStyle: baseStyle,
            tokens: tokens,
            trailing: blockTrailing,
            isProse: isProse,
          ),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: children,
    );
  }

  TextStyle _resolveBaseStyle(BuildContext context) {
    final tokens = context.yggTokens;
    if (widget.baseStyle != null) return widget.baseStyle!;
    if (widget.mode == YggMarkdownMode.prose) {
      return tokens.reading.bodyStyle(
        tokens.inkPrimary,
        platform: Theme.of(context).platform,
      );
    }
    return Theme.of(context).textTheme.bodyMedium?.copyWith(
          color: tokens.inkPrimary,
          fontSize: 13.5,
          height: 1.65,
        ) ??
        TextStyle(color: tokens.inkPrimary, fontSize: 13.5, height: 1.65);
  }

  Widget _buildBlock({
    required BuildContext context,
    required _MdBlock block,
    required TextStyle baseStyle,
    required YggThemeTokens tokens,
    required InlineSpan? trailing,
    required bool isProse,
  }) {
    switch (block) {
      case _MdDividerBlock():
        final divider = Divider(
          color: tokens.borderSubtle,
          height: 16,
          thickness: tokens.borderWidth,
        );
        if (trailing == null) return divider;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            divider,
            Text.rich(
              TextSpan(style: baseStyle, children: <InlineSpan>[trailing]),
            ),
          ],
        );

      case _MdHeadingBlock(:final level, :final inlines):
        final baseSize = baseStyle.fontSize ?? 13.5;
        final double delta = switch (level) {
          1 => 4.5,
          2 => 2.5,
          3 => 1.0,
          _ => 0.0,
        };
        final headingStyle = baseStyle.copyWith(
          fontSize: baseSize + delta,
          fontWeight: FontWeight.w600,
          color: tokens.inkPrimary,
          height: 1.4,
        );
        return Padding(
          padding: EdgeInsets.only(top: level == 1 ? 4 : 2),
          child: _buildRichText(
            context: context,
            inlines: inlines,
            style: headingStyle,
            tokens: tokens,
            trailing: trailing,
          ),
        );

      case _MdParagraphBlock(:final inlines):
        return _buildRichText(
          context: context,
          inlines: inlines,
          style: baseStyle,
          tokens: tokens,
          trailing: trailing,
        );

      case _MdQuoteBlock(:final inlines):
        final quoteStyle = baseStyle.copyWith(color: tokens.inkSecondary);
        return Container(
          padding: EdgeInsets.symmetric(
            horizontal: isProse ? 12 : 10,
            vertical: isProse ? 8 : 6,
          ),
          decoration: BoxDecoration(
            color: tokens.surfaceSubtle,
            borderRadius: BorderRadius.circular(tokens.radiusXs),
            border: Border(
              left: BorderSide(color: tokens.borderStrong, width: 2),
            ),
          ),
          child: _buildRichText(
            context: context,
            inlines: inlines,
            style: quoteStyle,
            tokens: tokens,
            trailing: trailing,
          ),
        );

      case _MdListItemBlock(:final marker, :final indentLevel, :final inlines):
        return Padding(
          padding: EdgeInsets.only(left: indentLevel * 16.0),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: Text(
                  marker,
                  style: baseStyle.copyWith(color: tokens.inkSecondary),
                ),
              ),
              Expanded(
                child: _buildRichText(
                  context: context,
                  inlines: inlines,
                  style: baseStyle,
                  tokens: tokens,
                  trailing: trailing,
                ),
              ),
            ],
          ),
        );

      case _MdCodeBlock(:final language, :final code):
        final codeBlock = _YggMarkdownCodeBlock(
          language: language,
          code: code,
          baseStyle: baseStyle,
        );
        if (trailing == null) return codeBlock;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            codeBlock,
            const SizedBox(height: 4),
            Text.rich(
              TextSpan(style: baseStyle, children: <InlineSpan>[trailing]),
            ),
          ],
        );

      case _MdTableBlock(:final headers, :final rows):
        final tableWidget = _YggMarkdownTableBlock(
          headers: headers,
          rows: rows,
          buildCellSpans: (List<_MdInline> cell, TextStyle cellStyle) =>
              _buildInlineSpans(
                context: context,
                inlines: cell,
                style: cellStyle,
                tokens: tokens,
              ),
          baseStyle: baseStyle,
        );
        if (trailing == null) return tableWidget;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            tableWidget,
            const SizedBox(height: 4),
            Text.rich(
              TextSpan(style: baseStyle, children: <InlineSpan>[trailing]),
            ),
          ],
        );
    }
  }

  Widget _buildRichText({
    required BuildContext context,
    required List<_MdInline> inlines,
    required TextStyle style,
    required YggThemeTokens tokens,
    InlineSpan? trailing,
  }) {
    final spans = _buildInlineSpans(
      context: context,
      inlines: inlines,
      style: style,
      tokens: tokens,
    );
    if (trailing != null) {
      spans.add(trailing);
    }
    return Text.rich(TextSpan(style: style, children: spans));
  }

  List<InlineSpan> _buildInlineSpans({
    required BuildContext context,
    required List<_MdInline> inlines,
    required TextStyle style,
    required YggThemeTokens tokens,
  }) {
    final platform = Theme.of(context).platform;
    final out = <InlineSpan>[];
    for (final node in inlines) {
      switch (node) {
        case _MdTextInline(:final text):
          out.add(TextSpan(text: text));
        case _MdCodeInline(:final code):
          final baseSize = style.fontSize ?? 13.5;
          out.add(
            TextSpan(
              text: code,
              style: yggMonoTextStyle(
                base: style,
                platform: platform,
                fontSize: (baseSize - 0.8).clamp(10.0, 22.0),
                color: tokens.inkPrimary,
              ).copyWith(backgroundColor: tokens.surfaceSubtle),
            ),
          );
        case _MdStyledInline(:final kind, :final children):
          final childStyle = switch (kind) {
            _MdStyleKind.bold => style.copyWith(fontWeight: FontWeight.w600),
            _MdStyleKind.italic => style.copyWith(fontStyle: FontStyle.italic),
            _MdStyleKind.boldItalic => style.copyWith(
              fontWeight: FontWeight.w600,
              fontStyle: FontStyle.italic,
            ),
            _MdStyleKind.strike => style.copyWith(
              decoration: TextDecoration.lineThrough,
            ),
          };
          out.add(
            TextSpan(
              style: childStyle,
              children: _buildInlineSpans(
                context: context,
                inlines: children,
                style: childStyle,
                tokens: tokens,
              ),
            ),
          );
        case _MdLinkInline(:final id, :final children):
          final recognizer = _linkRecognizerById[id];
          final linkStyle = recognizer != null
              ? style.copyWith(
                  color: tokens.semanticInfo,
                  decoration: TextDecoration.underline,
                  decorationColor: tokens.semanticInfo.withValues(alpha: 0.55),
                )
              : style.copyWith(color: tokens.inkSecondary);
          final labelChildren = _buildInlineSpans(
            context: context,
            inlines: children,
            style: linkStyle,
            tokens: tokens,
          );
          if (recognizer != null &&
              labelChildren.length == 1 &&
              labelChildren.first is TextSpan) {
            final only = labelChildren.first as TextSpan;
            out.add(
              TextSpan(
                text: only.text,
                style: linkStyle.merge(only.style),
                children: only.children,
                recognizer: recognizer,
              ),
            );
          } else {
            out.add(
              TextSpan(
                style: linkStyle,
                recognizer: recognizer,
                children: _attachRecognizer(labelChildren, recognizer),
              ),
            );
          }
      }
    }
    return out;
  }

  List<InlineSpan> _attachRecognizer(
    List<InlineSpan> spans,
    TapGestureRecognizer? recognizer,
  ) {
    if (recognizer == null) return spans;
    return spans
        .map((InlineSpan span) {
          if (span is TextSpan) {
            return TextSpan(
              text: span.text,
              style: span.style,
              recognizer: span.recognizer ?? recognizer,
              children: span.children != null
                  ? _attachRecognizer(span.children!, recognizer)
                  : null,
            );
          }
          return span;
        })
        .toList(growable: false);
  }
}

class _YggMarkdownCodeBlock extends StatefulWidget {
  const _YggMarkdownCodeBlock({
    required this.language,
    required this.code,
    required this.baseStyle,
  });

  final String language;
  final String code;
  final TextStyle baseStyle;

  @override
  State<_YggMarkdownCodeBlock> createState() => _YggMarkdownCodeBlockState();
}

class _YggMarkdownCodeBlockState extends State<_YggMarkdownCodeBlock> {
  final ScrollController _hScrollCtrl = ScrollController();
  bool _copied = false;
  Timer? _resetTimer;

  @override
  void dispose() {
    _resetTimer?.cancel();
    _hScrollCtrl.dispose();
    super.dispose();
  }

  Future<void> _copyCode() async {
    await Clipboard.setData(ClipboardData(text: widget.code));
    if (!mounted) return;
    _resetTimer?.cancel();
    setState(() => _copied = true);
    _resetTimer = Timer(const Duration(milliseconds: 1600), () {
      if (mounted) setState(() => _copied = false);
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final platform = Theme.of(context).platform;
    final lang = widget.language.trim();
    final baseSize = widget.baseStyle.fontSize ?? 13.5;

    return Container(
      decoration: BoxDecoration(
        color: tokens.surfaceSubtle,
        borderRadius: BorderRadius.circular(tokens.radiusSm),
        border: Border.all(
          color: tokens.borderSubtle,
          width: tokens.borderWidth,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
              border: Border(
                bottom: BorderSide(
                  color: tokens.borderSubtle,
                  width: tokens.borderWidth,
                ),
              ),
            ),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    lang,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: yggMonoTextStyle(
                      platform: platform,
                      fontSize: 10.5,
                      color: tokens.inkTertiary,
                    ),
                  ),
                ),
                Tooltip(
                  message: _copied
                      ? l10n.markdownCodeCopiedTooltip
                      : l10n.markdownCopyCodeTooltip,
                  child: InkWell(
                    borderRadius: BorderRadius.circular(tokens.radiusXs),
                    onTap: _copyCode,
                    child: Padding(
                      padding: const EdgeInsets.all(3),
                      child: Icon(
                        _copied ? YggIcons.check : YggIcons.copy,
                        size: 13,
                        color: _copied
                            ? tokens.semanticSuccess
                            : tokens.inkSecondary,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
          SingleChildScrollView(
            controller: _hScrollCtrl,
            scrollDirection: Axis.horizontal,
            primary: false,
            padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
            child: Text.rich(
              TextSpan(
                text: widget.code,
                style: yggMonoTextStyle(
                  platform: platform,
                  fontSize: (baseSize - 1.2).clamp(10.5, 16.0),
                  height: 1.5,
                  color: tokens.inkPrimary,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _YggMarkdownTableBlock extends StatefulWidget {
  const _YggMarkdownTableBlock({
    required this.headers,
    required this.rows,
    required this.buildCellSpans,
    required this.baseStyle,
  });

  final List<List<_MdInline>> headers;
  final List<List<List<_MdInline>>> rows;
  final List<InlineSpan> Function(List<_MdInline> cell, TextStyle cellStyle)
  buildCellSpans;
  final TextStyle baseStyle;

  @override
  State<_YggMarkdownTableBlock> createState() => _YggMarkdownTableBlockState();
}

class _YggMarkdownTableBlockState extends State<_YggMarkdownTableBlock> {
  final ScrollController _hScrollCtrl = ScrollController();

  @override
  void dispose() {
    _hScrollCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final headerStyle = widget.baseStyle.copyWith(
      fontWeight: FontWeight.w600,
      color: tokens.inkPrimary,
    );
    final cellStyle = widget.baseStyle.copyWith(color: tokens.inkPrimary);
    final colCount = widget.headers.length;

    return SingleChildScrollView(
      controller: _hScrollCtrl,
      scrollDirection: Axis.horizontal,
      primary: false,
      child: Table(
        defaultColumnWidth: const IntrinsicColumnWidth(),
        border: TableBorder.all(
          color: tokens.borderSubtle,
          width: tokens.borderWidth,
        ),
        children: <TableRow>[
          TableRow(
            decoration: BoxDecoration(color: tokens.surfaceSubtle),
            children: <Widget>[
              for (var c = 0; c < colCount; c++)
                Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 6,
                  ),
                  child: Text.rich(
                    TextSpan(
                      style: headerStyle,
                      children: widget.buildCellSpans(
                        widget.headers[c],
                        headerStyle,
                      ),
                    ),
                  ),
                ),
            ],
          ),
          for (final row in widget.rows)
            TableRow(
              children: <Widget>[
                for (var c = 0; c < colCount; c++)
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    child: Text.rich(
                      TextSpan(
                        style: cellStyle,
                        children: c < row.length
                            ? widget.buildCellSpans(row[c], cellStyle)
                            : const <InlineSpan>[],
                      ),
                    ),
                  ),
              ],
            ),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// AST & Parser (zero external dependencies)
// ---------------------------------------------------------------------------

sealed class _MdBlock {
  const _MdBlock();
}

final class _MdHeadingBlock extends _MdBlock {
  const _MdHeadingBlock({required this.level, required this.inlines});
  final int level;
  final List<_MdInline> inlines;
}

final class _MdParagraphBlock extends _MdBlock {
  const _MdParagraphBlock({required this.inlines});
  final List<_MdInline> inlines;
}

final class _MdQuoteBlock extends _MdBlock {
  const _MdQuoteBlock({required this.inlines});
  final List<_MdInline> inlines;
}

final class _MdListItemBlock extends _MdBlock {
  const _MdListItemBlock({
    required this.marker,
    required this.indentLevel,
    required this.inlines,
  });
  final String marker;
  final int indentLevel;
  final List<_MdInline> inlines;
}

final class _MdCodeBlock extends _MdBlock {
  const _MdCodeBlock({required this.language, required this.code});
  final String language;
  final String code;
}

final class _MdTableBlock extends _MdBlock {
  const _MdTableBlock({required this.headers, required this.rows});
  final List<List<_MdInline>> headers;
  final List<List<List<_MdInline>>> rows;
}

final class _MdDividerBlock extends _MdBlock {
  const _MdDividerBlock();
}

sealed class _MdInline {
  const _MdInline();
}

final class _MdTextInline extends _MdInline {
  const _MdTextInline(this.text);
  final String text;
}

final class _MdCodeInline extends _MdInline {
  const _MdCodeInline(this.code);
  final String code;
}

enum _MdStyleKind { bold, italic, boldItalic, strike }

final class _MdStyledInline extends _MdInline {
  const _MdStyledInline({required this.kind, required this.children});
  final _MdStyleKind kind;
  final List<_MdInline> children;
}

final class _MdLinkInline extends _MdInline {
  const _MdLinkInline({
    required this.id,
    required this.target,
    required this.children,
  });
  final int id;
  final String target;
  final List<_MdInline> children;
}

final RegExp _fenceOpenRe = RegExp(r'^\s{0,3}(`{3,}|~{3,})(.*)$');
final RegExp _headingRe = RegExp(r'^(#{1,4})\s+(.*)$');
final RegExp _dividerRe = RegExp(
  r'^\s{0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$',
);
final RegExp _ulItemRe = RegExp(r'^([ \t]*)[-*+]\s+(.*)$');
final RegExp _olItemRe = RegExp(r'^([ \t]*)(\d+)[.)]\s+(.*)$');
final RegExp _quoteRe = RegExp(r'^\s{0,3}> ?(.*)$');
final RegExp _tableSepCellRe = RegExp(r'^:?-{3,}:?$');

bool _isTableSeparatorLine(String line, int expectedCols) {
  if (!line.contains('|')) return false;
  final cells = _splitTableRow(line);
  if (cells.isEmpty || cells.length != expectedCols) return false;
  return cells.every((String c) => _tableSepCellRe.hasMatch(c.trim()));
}

List<String> _splitTableRow(String line) {
  var trimmed = line.trim();
  if (trimmed.startsWith('|')) {
    trimmed = trimmed.substring(1);
  }
  if (trimmed.endsWith('|') && !trimmed.endsWith(r'\|')) {
    trimmed = trimmed.substring(0, trimmed.length - 1);
  }
  final cells = <String>[];
  final buf = StringBuffer();
  for (var i = 0; i < trimmed.length; i++) {
    final ch = trimmed[i];
    if (ch == '\\' && i + 1 < trimmed.length && trimmed[i + 1] == '|') {
      buf.write('|');
      i++;
      continue;
    }
    if (ch == '|') {
      cells.add(buf.toString().trim());
      buf.clear();
      continue;
    }
    buf.write(ch);
  }
  cells.add(buf.toString().trim());
  return cells;
}

int _leadingIndentLevel(String whitespace) {
  var spaces = 0;
  for (var i = 0; i < whitespace.length; i++) {
    spaces += whitespace[i] == '\t' ? 2 : 1;
  }
  return (spaces ~/ 2).clamp(0, 6);
}

List<_MdBlock> _parseMarkdownBlocks(
  String rawText, {
  required YggMarkdownMode mode,
  required int Function() allocateLinkId,
}) {
  final normalized = rawText.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  final lines = normalized.split('\n');
  final blocks = <_MdBlock>[];
  final paragraphBuf = <String>[];
  final isAgent = mode == YggMarkdownMode.agent;

  void flushParagraph() {
    if (paragraphBuf.isEmpty) return;
    final joined = paragraphBuf.join('\n').trim();
    paragraphBuf.clear();
    if (joined.isEmpty) return;
    blocks.add(
      _MdParagraphBlock(
        inlines: _parseInlines(
          joined,
          mode: mode,
          allocateLinkId: allocateLinkId,
        ),
      ),
    );
  }

  var i = 0;
  while (i < lines.length) {
    final line = lines[i];

    // 空行分隔段落。
    if (line.trim().isEmpty) {
      flushParagraph();
      i++;
      continue;
    }

    // 围栏代码块（仅 agent 模式；流式未闭合时平滑渲染至末尾）。
    if (isAgent) {
      final fenceMatch = _fenceOpenRe.firstMatch(line);
      if (fenceMatch != null) {
        flushParagraph();
        final fenceMarker = fenceMatch.group(1)!;
        final fenceChar = fenceMarker[0];
        final fenceLen = fenceMarker.length;
        final info = (fenceMatch.group(2) ?? '').trim();
        final language = info.isEmpty ? '' : info.split(RegExp(r'\s+')).first;
        final closeRe = RegExp(
          '^\\s{0,3}${RegExp.escape(fenceChar)}{$fenceLen,}\\s*\$',
        );
        final codeLines = <String>[];
        i++;
        while (i < lines.length && !closeRe.hasMatch(lines[i])) {
          codeLines.add(lines[i]);
          i++;
        }
        if (i < lines.length) i++; // 跳过闭合围栏行。
        blocks.add(
          _MdCodeBlock(language: language, code: codeLines.join('\n')),
        );
        continue;
      }
    }

    // 水平/场景分隔线。
    if (_dividerRe.hasMatch(line)) {
      flushParagraph();
      blocks.add(const _MdDividerBlock());
      i++;
      continue;
    }

    // 引用块（连续 `> ` 行合并）。
    final quoteMatch = _quoteRe.firstMatch(line);
    if (quoteMatch != null) {
      flushParagraph();
      final quoteLines = <String>[];
      while (i < lines.length) {
        final qm = _quoteRe.firstMatch(lines[i]);
        if (qm == null) break;
        quoteLines.add(qm.group(1) ?? '');
        i++;
      }
      blocks.add(
        _MdQuoteBlock(
          inlines: _parseInlines(
            quoteLines.join('\n').trim(),
            mode: mode,
            allocateLinkId: allocateLinkId,
          ),
        ),
      );
      continue;
    }

    if (isAgent) {
      // 标题（# 至 ####）。
      final headingMatch = _headingRe.firstMatch(line);
      if (headingMatch != null) {
        flushParagraph();
        final level = headingMatch.group(1)!.length;
        final content = headingMatch.group(2)!.trim();
        blocks.add(
          _MdHeadingBlock(
            level: level,
            inlines: _parseInlines(
              content,
              mode: mode,
              allocateLinkId: allocateLinkId,
            ),
          ),
        );
        i++;
        continue;
      }

      // 简单 GFM 表格（表头行 + 分隔行 + 数据行）。
      if (line.contains('|') && i + 1 < lines.length) {
        final headerCells = _splitTableRow(line);
        if (headerCells.isNotEmpty &&
            _isTableSeparatorLine(lines[i + 1], headerCells.length)) {
          flushParagraph();
          final headers = headerCells
              .map(
                (String c) => _parseInlines(
                  c,
                  mode: mode,
                  allocateLinkId: allocateLinkId,
                ),
              )
              .toList(growable: false);
          i += 2;
          final rows = <List<List<_MdInline>>>[];
          while (i < lines.length &&
              lines[i].trim().isNotEmpty &&
              lines[i].contains('|')) {
            final rowCells = _splitTableRow(lines[i]);
            rows.add(
              rowCells
                  .map(
                    (String c) => _parseInlines(
                      c,
                      mode: mode,
                      allocateLinkId: allocateLinkId,
                    ),
                  )
                  .toList(growable: false),
            );
            i++;
          }
          blocks.add(_MdTableBlock(headers: headers, rows: rows));
          continue;
        }
      }

      // 无序列表项。
      final ulMatch = _ulItemRe.firstMatch(line);
      if (ulMatch != null) {
        flushParagraph();
        final indent = _leadingIndentLevel(ulMatch.group(1)!);
        final marker = indent == 0 ? '•' : '◦';
        blocks.add(
          _MdListItemBlock(
            marker: marker,
            indentLevel: indent,
            inlines: _parseInlines(
              ulMatch.group(2)!.trim(),
              mode: mode,
              allocateLinkId: allocateLinkId,
            ),
          ),
        );
        i++;
        continue;
      }

      // 有序列表项。
      final olMatch = _olItemRe.firstMatch(line);
      if (olMatch != null) {
        flushParagraph();
        final indent = _leadingIndentLevel(olMatch.group(1)!);
        final marker = '${olMatch.group(2)!}.';
        blocks.add(
          _MdListItemBlock(
            marker: marker,
            indentLevel: indent,
            inlines: _parseInlines(
              olMatch.group(3)!.trim(),
              mode: mode,
              allocateLinkId: allocateLinkId,
            ),
          ),
        );
        i++;
        continue;
      }
    }

    paragraphBuf.add(line);
    i++;
  }

  flushParagraph();
  return blocks;
}

bool _isAsciiAlnum(int codeUnit) {
  return (codeUnit >= 0x30 && codeUnit <= 0x39) || // 0-9
      (codeUnit >= 0x41 && codeUnit <= 0x5A) || // A-Z
      (codeUnit >= 0x61 && codeUnit <= 0x7A); // a-z
}

bool _isWhitespaceUnit(int codeUnit) {
  return codeUnit == 0x20 ||
      codeUnit == 0x09 ||
      codeUnit == 0x0A ||
      codeUnit == 0x0D;
}

int _findClosingDelimiter(
  String text,
  int start,
  String delim, {
  required bool protectUnderscore,
}) {
  final delimLen = delim.length;
  var pos = start;
  while (pos <= text.length - delimLen) {
    final idx = text.indexOf(delim, pos);
    if (idx < 0) return -1;
    // 跳过转义符。
    var backslashes = 0;
    var b = idx - 1;
    while (b >= 0 && text.codeUnitAt(b) == 0x5C) {
      backslashes++;
      b--;
    }
    if (backslashes.isOdd) {
      pos = idx + 1;
      continue;
    }
    // 闭合标记前不得紧邻空白字符。
    if (idx == start || _isWhitespaceUnit(text.codeUnitAt(idx - 1))) {
      pos = idx + 1;
      continue;
    }
    // 下划线标识符保护：闭合 `_` 后若紧邻 ASCII 字母或数字，不视作闭合。
    if (protectUnderscore) {
      final afterIdx = idx + delimLen;
      if (afterIdx < text.length && _isAsciiAlnum(text.codeUnitAt(afterIdx))) {
        pos = idx + 1;
        continue;
      }
    }
    // 对于单个 `*` / `_`，跳过更长的连续同字符标记（避免在 `**` 中误闭合 `*`）。
    if (delimLen == 1) {
      final ch = delim.codeUnitAt(0);
      final prevSame = idx > start && text.codeUnitAt(idx - 1) == ch;
      final nextSame = idx + 1 < text.length && text.codeUnitAt(idx + 1) == ch;
      if (prevSame || nextSame) {
        pos = idx + 1;
        continue;
      }
    }
    return idx;
  }
  return -1;
}

bool _canOpenUnderscore(String text, int index) {
  if (index <= 0) return true;
  return !_isAsciiAlnum(text.codeUnitAt(index - 1));
}

void _appendText(List<_MdInline> target, String text) {
  if (text.isEmpty) return;
  if (target.isNotEmpty && target.last is _MdTextInline) {
    final prev = target.removeLast() as _MdTextInline;
    target.add(_MdTextInline('${prev.text}$text'));
  } else {
    target.add(_MdTextInline(text));
  }
}

List<_MdInline> _parseInlines(
  String text, {
  required YggMarkdownMode mode,
  required int Function() allocateLinkId,
}) {
  final isAgent = mode == YggMarkdownMode.agent;
  final out = <_MdInline>[];
  var i = 0;

  while (i < text.length) {
    final ch = text.codeUnitAt(i);

    // 反斜杠转义常用标记字符。
    if (ch == 0x5C && i + 1 < text.length) {
      final next = text[i + 1];
      if (r'\`*_~[]()|'.contains(next)) {
        _appendText(out, next);
        i += 2;
        continue;
      }
    }

    // 行内代码（仅 agent 模式）。
    if (isAgent && ch == 0x60 /* ` */ ) {
      var tickCount = 1;
      while (i + tickCount < text.length &&
          text.codeUnitAt(i + tickCount) == 0x60) {
        tickCount++;
      }
      final delim = '`' * tickCount;
      var search = i + tickCount;
      var closeIdx = -1;
      while (search < text.length) {
        final idx = text.indexOf(delim, search);
        if (idx < 0) break;
        final nextSame =
            idx + tickCount < text.length &&
            text.codeUnitAt(idx + tickCount) == 0x60;
        final prevSame =
            idx > i + tickCount && text.codeUnitAt(idx - 1) == 0x60;
        if (!nextSame && !prevSame) {
          closeIdx = idx;
          break;
        }
        search = idx + 1;
      }
      if (closeIdx > i + tickCount) {
        out.add(_MdCodeInline(text.substring(i + tickCount, closeIdx)));
        i = closeIdx + tickCount;
        continue;
      }
      _appendText(out, delim);
      i += tickCount;
      continue;
    }

    // 链接 `[label](target)`（仅 agent 模式）。
    if (isAgent && ch == 0x5B /* [ */ ) {
      final closeBracket = text.indexOf(']', i + 1);
      if (closeBracket > i + 1 &&
          closeBracket + 1 < text.length &&
          text.codeUnitAt(closeBracket + 1) == 0x28 /* ( */ ) {
        final closeParen = _findMatchingParen(text, closeBracket + 1);
        if (closeParen > closeBracket + 1) {
          final labelRaw = text.substring(i + 1, closeBracket);
          final targetRaw = text.substring(closeBracket + 2, closeParen);
          if (!labelRaw.contains('\n') && !targetRaw.contains('\n')) {
            out.add(
              _MdLinkInline(
                id: allocateLinkId(),
                target: targetRaw,
                children: _parseInlines(
                  labelRaw,
                  mode: mode,
                  allocateLinkId: allocateLinkId,
                ),
              ),
            );
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    // 删除线 `~~...~~`。
    if (ch == 0x7E /* ~ */ &&
        i + 1 < text.length &&
        text.codeUnitAt(i + 1) == 0x7E) {
      final contentStart = i + 2;
      if (contentStart < text.length &&
          !_isWhitespaceUnit(text.codeUnitAt(contentStart))) {
        final closeIdx = _findClosingDelimiter(
          text,
          contentStart,
          '~~',
          protectUnderscore: false,
        );
        if (closeIdx > contentStart) {
          out.add(
            _MdStyledInline(
              kind: _MdStyleKind.strike,
              children: _parseInlines(
                text.substring(contentStart, closeIdx),
                mode: mode,
                allocateLinkId: allocateLinkId,
              ),
            ),
          );
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // 粗斜体 / 加粗 / 斜体（`*` 与 `_`，后者启用 ASCII 标识符保护）。
    if (ch == 0x2A /* * */ || ch == 0x5F /* _ */ ) {
      final isUnderscore = ch == 0x5F;
      if (!isUnderscore || _canOpenUnderscore(text, i)) {
        final delimChar = isUnderscore ? '_' : '*';
        var run = 1;
        while (i + run < text.length && text.codeUnitAt(i + run) == ch) {
          run++;
        }
        // 优先尝试 3（粗斜体）→ 2（加粗）→ 1（斜体）。
        final candidates = run >= 3
            ? const <(int, _MdStyleKind)>[
                (3, _MdStyleKind.boldItalic),
                (2, _MdStyleKind.bold),
                (1, _MdStyleKind.italic),
              ]
            : run == 2
            ? const <(int, _MdStyleKind)>[
                (2, _MdStyleKind.bold),
                (1, _MdStyleKind.italic),
              ]
            : const <(int, _MdStyleKind)>[(1, _MdStyleKind.italic)];

        var matched = false;
        for (final (len, kind) in candidates) {
          final contentStart = i + len;
          if (contentStart >= text.length ||
              _isWhitespaceUnit(text.codeUnitAt(contentStart))) {
            continue;
          }
          final delim = delimChar * len;
          final closeIdx = _findClosingDelimiter(
            text,
            contentStart,
            delim,
            protectUnderscore: isUnderscore,
          );
          if (closeIdx > contentStart) {
            out.add(
              _MdStyledInline(
                kind: kind,
                children: _parseInlines(
                  text.substring(contentStart, closeIdx),
                  mode: mode,
                  allocateLinkId: allocateLinkId,
                ),
              ),
            );
            i = closeIdx + len;
            matched = true;
            break;
          }
        }
        if (matched) continue;
        // 未闭合标记：按原字面文本输出整段连续标记，避免后续子串误配对。
        _appendText(out, delimChar * run);
        i += run;
        continue;
      }
    }

    _appendText(out, text[i]);
    i++;
  }

  return out;
}

int _findMatchingParen(String text, int openIndex) {
  var depth = 0;
  for (var i = openIndex; i < text.length; i++) {
    final ch = text.codeUnitAt(i);
    if (ch == 0x0A) return -1;
    if (ch == 0x28 /* ( */ ) {
      depth++;
    } else if (ch == 0x29 /* ) */ ) {
      depth--;
      if (depth == 0) return i;
    }
  }
  return -1;
}
