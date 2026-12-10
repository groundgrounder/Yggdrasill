import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';

enum IdeDiffLineKind { equal, added, removed, empty }

class IdeDiffRow {
  const IdeDiffRow({
    this.leftLineNo,
    this.leftText = '',
    this.leftKind = IdeDiffLineKind.empty,
    this.rightLineNo,
    this.rightText = '',
    this.rightKind = IdeDiffLineKind.empty,
  });

  final int? leftLineNo;
  final String leftText;
  final IdeDiffLineKind leftKind;
  final int? rightLineNo;
  final String rightText;
  final IdeDiffLineKind rightKind;
}

class IdeSideBySideDiff {
  const IdeSideBySideDiff({
    required this.rows,
    required this.addedLines,
    required this.removedLines,
  });

  final List<IdeDiffRow> rows;
  final int addedLines;
  final int removedLines;

  bool get hasChanges => addedLines > 0 || removedLines > 0;
}

/// 纯 Dart 确定性双列逐行 LCS Diff 计算（针对超长文件自动退化为前缀/后缀窗口以保证零卡顿）。
IdeSideBySideDiff computeSideBySideDiff(String before, String after) {
  final normBefore = before.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  final normAfter = after.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  final leftLines = normBefore.isEmpty
      ? const <String>[]
      : normBefore.split('\n');
  final rightLines = normAfter.isEmpty
      ? const <String>[]
      : normAfter.split('\n');

  // 裁剪公共前后缀以极大缩小 DP 矩阵
  var prefix = 0;
  final minLen = math.min(leftLines.length, rightLines.length);
  while (prefix < minLen && leftLines[prefix] == rightLines[prefix]) {
    prefix++;
  }
  var suffix = 0;
  while (suffix < minLen - prefix &&
      leftLines[leftLines.length - 1 - suffix] ==
          rightLines[rightLines.length - 1 - suffix]) {
    suffix++;
  }

  final rows = <IdeDiffRow>[];
  var added = 0;
  var removed = 0;

  for (var i = 0; i < prefix; i++) {
    rows.add(
      IdeDiffRow(
        leftLineNo: i + 1,
        leftText: leftLines[i],
        leftKind: IdeDiffLineKind.equal,
        rightLineNo: i + 1,
        rightText: rightLines[i],
        rightKind: IdeDiffLineKind.equal,
      ),
    );
  }

  final midLeft = leftLines.sublist(prefix, leftLines.length - suffix);
  final midRight = rightLines.sublist(prefix, rightLines.length - suffix);

  if (midLeft.length * midRight.length <= 250000) {
    final m = midLeft.length;
    final n = midRight.length;
    final dp = List<List<int>>.generate(
      m + 1,
      (_) => List<int>.filled(n + 1, 0),
    );
    for (var i = m - 1; i >= 0; i--) {
      for (var j = n - 1; j >= 0; j--) {
        if (midLeft[i] == midRight[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
    }

    var i = 0;
    var j = 0;
    final pendingRemoved = <(int, String)>[];
    final pendingAdded = <(int, String)>[];

    void flushPending() {
      final count = math.max(pendingRemoved.length, pendingAdded.length);
      for (var k = 0; k < count; k++) {
        final l = k < pendingRemoved.length ? pendingRemoved[k] : null;
        final r = k < pendingAdded.length ? pendingAdded[k] : null;
        if (l != null) removed++;
        if (r != null) added++;
        rows.add(
          IdeDiffRow(
            leftLineNo: l?.$1,
            leftText: l?.$2 ?? '',
            leftKind: l != null
                ? IdeDiffLineKind.removed
                : IdeDiffLineKind.empty,
            rightLineNo: r?.$1,
            rightText: r?.$2 ?? '',
            rightKind: r != null
                ? IdeDiffLineKind.added
                : IdeDiffLineKind.empty,
          ),
        );
      }
      pendingRemoved.clear();
      pendingAdded.clear();
    }

    while (i < m && j < n) {
      if (midLeft[i] == midRight[j]) {
        flushPending();
        rows.add(
          IdeDiffRow(
            leftLineNo: prefix + i + 1,
            leftText: midLeft[i],
            leftKind: IdeDiffLineKind.equal,
            rightLineNo: prefix + j + 1,
            rightText: midRight[j],
            rightKind: IdeDiffLineKind.equal,
          ),
        );
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        pendingRemoved.add((prefix + i + 1, midLeft[i]));
        i++;
      } else {
        pendingAdded.add((prefix + j + 1, midRight[j]));
        j++;
      }
    }
    while (i < m) {
      pendingRemoved.add((prefix + i + 1, midLeft[i]));
      i++;
    }
    while (j < n) {
      pendingAdded.add((prefix + j + 1, midRight[j]));
      j++;
    }
    flushPending();
  } else {
    final maxMid = math.max(midLeft.length, midRight.length);
    for (var k = 0; k < maxMid; k++) {
      final hasL = k < midLeft.length;
      final hasR = k < midRight.length;
      if (hasL) removed++;
      if (hasR) added++;
      rows.add(
        IdeDiffRow(
          leftLineNo: hasL ? prefix + k + 1 : null,
          leftText: hasL ? midLeft[k] : '',
          leftKind: hasL ? IdeDiffLineKind.removed : IdeDiffLineKind.empty,
          rightLineNo: hasR ? prefix + k + 1 : null,
          rightText: hasR ? midRight[k] : '',
          rightKind: hasR ? IdeDiffLineKind.added : IdeDiffLineKind.empty,
        ),
      );
    }
  }

  for (var s = 0; s < suffix; s++) {
    final lIdx = leftLines.length - suffix + s;
    final rIdx = rightLines.length - suffix + s;
    rows.add(
      IdeDiffRow(
        leftLineNo: lIdx + 1,
        leftText: leftLines[lIdx],
        leftKind: IdeDiffLineKind.equal,
        rightLineNo: rIdx + 1,
        rightText: rightLines[rIdx],
        rightKind: IdeDiffLineKind.equal,
      ),
    );
  }

  return IdeSideBySideDiff(
    rows: rows,
    addedLines: added,
    removedLines: removed,
  );
}

/// 双列并排 Diff 对比视图。
class IdeDiffViewer extends StatelessWidget {
  const IdeDiffViewer({
    super.key,
    required this.before,
    required this.after,
    required this.leftLabel,
    required this.rightLabel,
    required this.headerTitle,
    this.onApply,
    this.onDiscard,
    this.applyLabel,
    this.discardLabel,
  });

  final String before;
  final String after;
  final String leftLabel;
  final String rightLabel;
  final String headerTitle;
  final VoidCallback? onApply;
  final VoidCallback? onDiscard;
  final String? applyLabel;
  final String? discardLabel;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final diff = computeSideBySideDiff(before, after);

    final addedBg = tokens.semanticSuccess.withValues(
      alpha: isDark ? 0.16 : 0.11,
    );
    final removedBg = tokens.semanticError.withValues(
      alpha: isDark ? 0.16 : 0.11,
    );
    final emptyBg = tokens.surfaceSubtle.withValues(alpha: 0.45);
    final monoStyle = TextStyle(
      fontFamily: 'Menlo',
      fontFamilyFallback: const <String>['SF Mono', 'Consolas', 'monospace'],
      fontSize: 12.5,
      height: 1.55,
      color: tokens.inkPrimary,
    );

    return Container(
      key: const Key('ide-diff-viewer'),
      color: tokens.surface,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Container(
            height: 38,
            padding: const EdgeInsets.symmetric(horizontal: YggSpacing.md),
            decoration: BoxDecoration(
              color: tokens.surfaceElevated,
              border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
            ),
            child: Row(
              children: <Widget>[
                Icon(
                  YggIcons.diff,
                  size: 16,
                  color: tokens.inkSecondary,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    headerTitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelMedium?.copyWith(
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: tokens.surface,
                    borderRadius: BorderRadius.circular(YggRadii.pill),
                    border: Border.all(color: tokens.borderSubtle),
                  ),
                  child: Text(
                    l10n.ideDiffStats(diff.addedLines, diff.removedLines),
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      fontFamily: 'Menlo',
                      color: diff.hasChanges
                          ? tokens.inkPrimary
                          : tokens.inkSecondary,
                    ),
                  ),
                ),
                if (onDiscard != null && diff.hasChanges) ...<Widget>[
                  const SizedBox(width: 8),
                  TextButton(
                    key: const Key('ide-diff-discard-button'),
                    style: TextButton.styleFrom(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 4,
                      ),
                      minimumSize: Size.zero,
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    onPressed: onDiscard,
                    child: Text(
                      discardLabel ?? l10n.ideDiffDiscardChanges,
                      style: TextStyle(
                        fontSize: 12,
                        color: tokens.semanticError,
                      ),
                    ),
                  ),
                ],
                if (onApply != null && diff.hasChanges) ...<Widget>[
                  const SizedBox(width: 6),
                  FilledButton(
                    key: const Key('ide-diff-apply-button'),
                    style: FilledButton.styleFrom(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 5,
                      ),
                      minimumSize: Size.zero,
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    onPressed: onApply,
                    child: Text(
                      applyLabel ?? l10n.ideDiffApplyChanges,
                      style: const TextStyle(fontSize: 12),
                    ),
                  ),
                ],
              ],
            ),
          ),
          // 列标题
          Container(
            height: 28,
            decoration: BoxDecoration(
              color: tokens.canvas,
              border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
            ),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    child: Text(
                      leftLabel,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkSecondary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ),
                VerticalDivider(width: 1, color: tokens.borderSubtle),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    child: Text(
                      rightLabel,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkSecondary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: !diff.hasChanges
                ? Center(
                    child: Text(
                      l10n.ideDiffNoChanges,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: tokens.inkSecondary,
                      ),
                    ),
                  )
                : ListView.builder(
                    itemCount: diff.rows.length,
                    itemBuilder: (BuildContext context, int idx) {
                      final row = diff.rows[idx];
                      return IntrinsicHeight(
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: <Widget>[
                            Expanded(
                              child: _DiffCell(
                                lineNo: row.leftLineNo,
                                text: row.leftText,
                                marker: row.leftKind == IdeDiffLineKind.removed
                                    ? '-'
                                    : ' ',
                                markerColor: tokens.semanticError,
                                bgColor: row.leftKind == IdeDiffLineKind.removed
                                    ? removedBg
                                    : row.leftKind == IdeDiffLineKind.empty
                                    ? emptyBg
                                    : Colors.transparent,
                                monoStyle: monoStyle,
                                tokens: tokens,
                              ),
                            ),
                            Container(width: 1, color: tokens.borderSubtle),
                            Expanded(
                              child: _DiffCell(
                                lineNo: row.rightLineNo,
                                text: row.rightText,
                                marker: row.rightKind == IdeDiffLineKind.added
                                    ? '+'
                                    : ' ',
                                markerColor: tokens.semanticSuccess,
                                bgColor: row.rightKind == IdeDiffLineKind.added
                                    ? addedBg
                                    : row.rightKind == IdeDiffLineKind.empty
                                    ? emptyBg
                                    : Colors.transparent,
                                monoStyle: monoStyle,
                                tokens: tokens,
                              ),
                            ),
                          ],
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

class _DiffCell extends StatelessWidget {
  const _DiffCell({
    required this.lineNo,
    required this.text,
    required this.marker,
    required this.markerColor,
    required this.bgColor,
    required this.monoStyle,
    required this.tokens,
  });

  final int? lineNo;
  final String text;
  final String marker;
  final Color markerColor;
  final Color bgColor;
  final TextStyle monoStyle;
  final YggThemeTokens tokens;

  @override
  Widget build(BuildContext context) {
    return Container(
      color: bgColor,
      padding: const EdgeInsets.symmetric(vertical: 1.5),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            width: 40,
            child: Padding(
              padding: const EdgeInsets.only(right: 6),
              child: Text(
                lineNo == null ? '' : '$lineNo',
                textAlign: TextAlign.right,
                style: monoStyle.copyWith(
                  fontSize: 11,
                  color: tokens.inkTertiary,
                ),
              ),
            ),
          ),
          SizedBox(
            width: 14,
            child: Text(
              marker,
              style: monoStyle.copyWith(
                fontWeight: FontWeight.w700,
                color: markerColor,
              ),
            ),
          ),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(right: 10),
              child: Text(text, style: monoStyle, softWrap: true),
            ),
          ),
        ],
      ),
    );
  }
}
