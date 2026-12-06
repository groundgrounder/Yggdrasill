import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/novel_models.dart';
import '../../theme/ygg_tokens.dart';

class NovelExportChoice {
  const NovelExportChoice({required this.scope, required this.format});

  final String scope;
  final String format;
}

/// 导出成书弹窗：支持选择范围（主线 / 番外 / 当前章 / 全书）与格式（Markdown / EPUB 3 / 纯文本）。
class NovelExportDialog extends StatefulWidget {
  const NovelExportDialog({
    super.key,
    required this.workspace,
    required this.activeChapterId,
  });

  final NovelWorkspaceModel workspace;
  final String? activeChapterId;

  @override
  State<NovelExportDialog> createState() => _NovelExportDialogState();
}

class _NovelExportDialogState extends State<NovelExportDialog> {
  String _scope = 'main';
  String _format = 'epub';

  @override
  void initState() {
    super.initState();
    final active = widget.workspace.chapterById(widget.activeChapterId);
    if (active != null && active.branchId != 'main') {
      _scope = 'branch:${active.branchId}';
    } else if (widget.workspace.chaptersForBranch('main').isEmpty &&
        active != null) {
      _scope = 'chapter:${active.id}';
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;

    final scopeItems = <DropdownMenuItem<String>>[
      DropdownMenuItem<String>(
        value: 'main',
        child: Text(l10n.novelExportScopeMain),
      ),
      for (final br in widget.workspace.branches)
        DropdownMenuItem<String>(
          value: 'branch:${br.id}',
          child: Text(
            l10n.novelExportScopeBranch(br.title),
            overflow: TextOverflow.ellipsis,
          ),
        ),
      if (widget.activeChapterId != null)
        DropdownMenuItem<String>(
          value: 'chapter:${widget.activeChapterId}',
          child: Text(l10n.novelExportScopeCurrentChapter),
        ),
      if (widget.workspace.branches.isNotEmpty)
        DropdownMenuItem<String>(
          value: 'all',
          child: Text(l10n.novelExportScopeAll),
        ),
    ];

    if (!scopeItems.any((item) => item.value == _scope)) {
      _scope = scopeItems.first.value!;
    }

    return AlertDialog(
      key: const Key('novel-export-dialog'),
      title: Text(l10n.novelExportDialogTitle),
      content: SizedBox(
        width: 400,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            DropdownButtonFormField<String>(
              key: const Key('novel-export-scope-dropdown'),
              initialValue: _scope,
              isExpanded: true,
              decoration: InputDecoration(
                labelText: l10n.novelExportScopeLabel,
                border: const OutlineInputBorder(),
                isDense: true,
              ),
              items: scopeItems,
              onChanged: (String? v) {
                if (v != null) setState(() => _scope = v);
              },
            ),
            const SizedBox(height: YggSpacing.md),
            Text(
              l10n.novelExportFormatLabel,
              style: Theme.of(context).textTheme.labelMedium,
            ),
            const SizedBox(height: YggSpacing.sm),
            Wrap(
              spacing: YggSpacing.sm,
              runSpacing: YggSpacing.sm,
              children: <Widget>[
                ChoiceChip(
                  key: const Key('novel-export-format-md'),
                  label: Text(l10n.novelExportFormatMd),
                  selected: _format == 'md',
                  onSelected: (_) => setState(() => _format = 'md'),
                ),
                ChoiceChip(
                  key: const Key('novel-export-format-epub'),
                  label: Text(l10n.novelExportFormatEpub),
                  selected: _format == 'epub',
                  onSelected: (_) => setState(() => _format = 'epub'),
                ),
                ChoiceChip(
                  key: const Key('novel-export-format-txt'),
                  label: Text(l10n.novelExportFormatTxt),
                  selected: _format == 'txt',
                  onSelected: (_) => setState(() => _format = 'txt'),
                ),
              ],
            ),
          ],
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.commonCancel),
        ),
        FilledButton.icon(
          key: const Key('novel-export-confirm-button'),
          onPressed: () => Navigator.of(
            context,
          ).pop(NovelExportChoice(scope: _scope, format: _format)),
          icon: const Icon(Icons.download_outlined, size: 17),
          label: Text(l10n.novelExportAction),
        ),
      ],
    );
  }
}
