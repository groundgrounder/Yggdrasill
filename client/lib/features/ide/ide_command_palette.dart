import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../l10n/app_localizations.dart';
import '../../models/ide_models.dart';
import '../../theme/ygg_tokens.dart';

enum IdePaletteItemKind { file, symbol, command }

class IdePaletteCommand {
  const IdePaletteCommand({
    required this.id,
    required this.title,
    required this.subtitle,
    required this.icon,
    required this.onExecute,
    this.shortcutHint,
  });

  final String id;
  final String title;
  final String subtitle;
  final IconData icon;
  final VoidCallback onExecute;
  final String? shortcutHint;
}

class IdePaletteCandidate {
  const IdePaletteCandidate({
    required this.kind,
    required this.title,
    required this.subtitle,
    required this.badge,
    required this.icon,
    required this.score,
    this.filePath,
    this.line,
    this.command,
  });

  final IdePaletteItemKind kind;
  final String title;
  final String subtitle;
  final String badge;
  final IconData icon;
  final int score;
  final String? filePath;
  final int? line;
  final IdePaletteCommand? command;
}

/// 中英文分词模糊匹配打分：支持空格多词 AND、前缀/连续子串高分与字符有序子序列匹配。
int ideFuzzyScore(String rawQuery, String haystack) {
  final q = rawQuery.trim().toLowerCase();
  if (q.isEmpty) return 1;
  final target = haystack.toLowerCase();
  final tokens = q.split(RegExp(r'\s+')).where((t) => t.isNotEmpty).toList();
  var total = 0;

  for (final token in tokens) {
    final idx = target.indexOf(token);
    if (idx >= 0) {
      total += idx == 0 ? 120 : (80 - idx.clamp(0, 50));
      continue;
    }
    // 字符有序子序列匹配（适合中英文简拼或跳字匹配，如 "tyjy" 或 "桃义"）
    var ti = 0;
    var matched = 0;
    var consecutive = 0;
    var subScore = 0;
    for (var qi = 0; qi < token.length; qi++) {
      final ch = token[qi];
      final found = target.indexOf(ch, ti);
      if (found < 0) return 0;
      if (found == ti) {
        consecutive++;
        subScore += 8 + consecutive * 2;
      } else {
        consecutive = 0;
        subScore += 4;
      }
      ti = found + 1;
      matched++;
    }
    if (matched < token.length) return 0;
    total += subScore;
  }
  return total;
}

/// 居中浮层 `Ctrl/Cmd+P` 全局语义快速跳转与命令面板。
class IdeCommandPalette extends StatefulWidget {
  const IdeCommandPalette({
    super.key,
    required this.filePaths,
    required this.symbols,
    required this.commands,
    required this.onSelectFile,
    this.initialQuery = '',
  });

  final List<String> filePaths;
  final List<IdeSymbol> symbols;
  final List<IdePaletteCommand> commands;
  final void Function(String filePath, int line) onSelectFile;
  final String initialQuery;

  @override
  State<IdeCommandPalette> createState() => _IdeCommandPaletteState();
}

class _IdeCommandPaletteState extends State<IdeCommandPalette> {
  late final TextEditingController _queryCtrl;
  final FocusNode _focusNode = FocusNode();
  int _selectedIndex = 0;

  @override
  void initState() {
    super.initState();
    _queryCtrl = TextEditingController(text: widget.initialQuery);
    _queryCtrl.addListener(() {
      if (mounted) {
        setState(() => _selectedIndex = 0);
      }
    });
  }

  @override
  void dispose() {
    _queryCtrl.dispose();
    _focusNode.dispose();
    super.dispose();
  }

  List<IdePaletteCandidate> _buildCandidates(AppLocalizations l10n) {
    final raw = _queryCtrl.text.trim();
    final commandOnly = raw.startsWith('>');
    final query = commandOnly ? raw.substring(1).trim() : raw;
    final list = <IdePaletteCandidate>[];

    // 1. IDE 命令
    for (final cmd in widget.commands) {
      final score = query.isEmpty
          ? (commandOnly ? 100 : 12)
          : ideFuzzyScore(query, '${cmd.title} ${cmd.subtitle} ${cmd.id}');
      if (score > 0) {
        list.add(
          IdePaletteCandidate(
            kind: IdePaletteItemKind.command,
            title: cmd.title,
            subtitle: cmd.subtitle,
            badge: l10n.idePaletteKindCommand,
            icon: cmd.icon,
            score: score + (commandOnly ? 50 : 0),
            command: cmd,
          ),
        );
      }
    }

    if (!commandOnly) {
      // 2. 全量世界书实体符号
      for (final sym in widget.symbols) {
        final searchTarget =
            '${sym.name} ${sym.shortId} ${sym.id} ${sym.type} ${sym.file} ${sym.summary}';
        final score = query.isEmpty ? 30 : ideFuzzyScore(query, searchTarget);
        if (score > 0) {
          list.add(
            IdePaletteCandidate(
              kind: IdePaletteItemKind.symbol,
              title: sym.name == sym.shortId
                  ? sym.name
                  : '${sym.name} (${sym.shortId})',
              subtitle: sym.file.isEmpty
                  ? sym.summary
                  : '${sym.file}:${sym.line}',
              badge: sym.type,
              icon: _iconForSymbolType(sym.type),
              score: score + 10,
              filePath: sym.file,
              line: sym.line,
            ),
          );
        }
      }

      // 3. 项目文件
      for (final path in widget.filePaths) {
        final name = path.split('/').last;
        final score = query.isEmpty ? 20 : ideFuzzyScore(query, '$name $path');
        if (score > 0) {
          list.add(
            IdePaletteCandidate(
              kind: IdePaletteItemKind.file,
              title: name,
              subtitle: path,
              badge: l10n.idePaletteKindFile,
              icon: Icons.description_outlined,
              score: score,
              filePath: path,
              line: 1,
            ),
          );
        }
      }
    }

    list.sort((a, b) => b.score.compareTo(a.score));
    return list.take(40).toList();
  }

  IconData _iconForSymbolType(String type) {
    switch (type) {
      case YggIdeSchema.typeEvent:
        return Icons.bolt_outlined;
      case YggIdeSchema.typeChain:
        return Icons.timeline_rounded;
      case YggIdeSchema.typeGroup:
        return Icons.person_outline_rounded;
      case YggIdeSchema.typeProfile:
        return Icons.badge_outlined;
      case YggIdeSchema.typeEntry:
        return Icons.place_outlined;
      case YggIdeSchema.typeWorldline:
        return Icons.alt_route_rounded;
      case YggIdeSchema.typeOpeningPlan:
        return Icons.flag_outlined;
      case YggIdeSchema.typeMark:
        return Icons.bookmark_border_rounded;
      default:
        return Icons.tag_rounded;
    }
  }

  void _activate(IdePaletteCandidate item) {
    Navigator.of(context).pop();
    if (item.kind == IdePaletteItemKind.command && item.command != null) {
      item.command!.onExecute();
    } else if (item.filePath != null && item.filePath!.isNotEmpty) {
      widget.onSelectFile(item.filePath!, item.line ?? 1);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final candidates = _buildCandidates(l10n);
    final safeIndex = candidates.isEmpty
        ? 0
        : _selectedIndex.clamp(0, candidates.length - 1);

    return Dialog(
      backgroundColor: Colors.transparent,
      insetPadding: const EdgeInsets.fromLTRB(24, 68, 24, 24),
      alignment: Alignment.topCenter,
      child: Focus(
        onKeyEvent: (FocusNode node, KeyEvent event) {
          if (event is! KeyDownEvent && event is! KeyRepeatEvent) {
            return KeyEventResult.ignored;
          }
          if (event.logicalKey == LogicalKeyboardKey.escape) {
            Navigator.of(context).pop();
            return KeyEventResult.handled;
          }
          if (event.logicalKey == LogicalKeyboardKey.arrowDown &&
              candidates.isNotEmpty) {
            setState(() {
              _selectedIndex = (safeIndex + 1) % candidates.length;
            });
            return KeyEventResult.handled;
          }
          if (event.logicalKey == LogicalKeyboardKey.arrowUp &&
              candidates.isNotEmpty) {
            setState(() {
              _selectedIndex =
                  (safeIndex - 1 + candidates.length) % candidates.length;
            });
            return KeyEventResult.handled;
          }
          if (event.logicalKey == LogicalKeyboardKey.enter &&
              candidates.isNotEmpty) {
            _activate(candidates[safeIndex]);
            return KeyEventResult.handled;
          }
          return KeyEventResult.ignored;
        },
        child: Container(
          key: const Key('ide-command-palette'),
          width: 620,
          constraints: const BoxConstraints(maxHeight: 460),
          decoration: BoxDecoration(
            color: tokens.surface,
            borderRadius: BorderRadius.circular(YggRadii.lg),
            border: Border.all(color: tokens.borderStrong),
            boxShadow: <BoxShadow>[
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.14),
                blurRadius: 24,
                offset: const Offset(0, 10),
              ),
            ],
          ),
          clipBehavior: Clip.antiAlias,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              // 顶部搜索输入行
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: tokens.surfaceElevated,
                  border: Border(
                    bottom: BorderSide(color: tokens.borderSubtle),
                  ),
                ),
                child: Row(
                  children: <Widget>[
                    Icon(
                      Icons.search_rounded,
                      size: 18,
                      color: tokens.accentForest,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextField(
                        key: const Key('ide-palette-input'),
                        controller: _queryCtrl,
                        focusNode: _focusNode,
                        autofocus: true,
                        onSubmitted: (_) {
                          if (candidates.isNotEmpty) {
                            _activate(candidates[safeIndex]);
                          }
                        },
                        style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                          color: tokens.inkPrimary,
                        ),
                        decoration: InputDecoration(
                          isDense: true,
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                          contentPadding: EdgeInsets.zero,
                          hintText: l10n.idePaletteSearchHint,
                          hintStyle: TextStyle(color: tokens.inkTertiary),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              Flexible(
                child: candidates.isEmpty
                    ? Padding(
                        padding: const EdgeInsets.all(28),
                        child: Text(
                          l10n.idePaletteEmpty,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      )
                    : ListView.builder(
                        shrinkWrap: true,
                        padding: const EdgeInsets.symmetric(vertical: 6),
                        itemCount: candidates.length,
                        itemBuilder: (BuildContext context, int index) {
                          final item = candidates[index];
                          final selected = index == safeIndex;
                          return InkWell(
                            key: Key('ide-palette-item-$index'),
                            onTap: () => _activate(item),
                            onHover: (bool hovering) {
                              if (hovering && _selectedIndex != index) {
                                setState(() => _selectedIndex = index);
                              }
                            },
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 8,
                              ),
                              color: selected
                                  ? tokens.accentForestSoft
                                  : Colors.transparent,
                              child: Row(
                                children: <Widget>[
                                  Icon(
                                    item.icon,
                                    size: 16,
                                    color: item.kind ==
                                            IdePaletteItemKind.command
                                        ? tokens.accentAmber
                                        : tokens.accentForest,
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      mainAxisSize: MainAxisSize.min,
                                      children: <Widget>[
                                        Text(
                                          item.title,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: Theme.of(context)
                                              .textTheme
                                              .bodyMedium
                                              ?.copyWith(
                                                fontWeight: selected
                                                    ? FontWeight.w600
                                                    : FontWeight.w500,
                                                color: tokens.inkPrimary,
                                              ),
                                        ),
                                        if (item.subtitle.isNotEmpty)
                                          Text(
                                            item.subtitle,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: Theme.of(context)
                                                .textTheme
                                                .labelSmall
                                                ?.copyWith(
                                                  color: tokens.inkSecondary,
                                                ),
                                          ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 7,
                                      vertical: 2,
                                    ),
                                    decoration: BoxDecoration(
                                      color: tokens.surfaceSubtle,
                                      borderRadius: BorderRadius.circular(
                                        YggRadii.sm,
                                      ),
                                      border: Border.all(
                                        color: tokens.borderSubtle,
                                      ),
                                    ),
                                    child: Text(
                                      item.badge,
                                      style: Theme.of(context)
                                          .textTheme
                                          .labelSmall
                                          ?.copyWith(
                                            fontSize: 10.5,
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
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 7,
                ),
                decoration: BoxDecoration(
                  color: tokens.canvas,
                  border: Border(top: BorderSide(color: tokens.borderSubtle)),
                ),
                child: Row(
                  children: <Widget>[
                    Text(
                      l10n.idePaletteHintKeys,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkTertiary,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
