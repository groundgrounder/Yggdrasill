import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/novel_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';

class NovelExportChoice {
  const NovelExportChoice({required this.scope, required this.format});

  final String scope;
  final String format;
}

/// 导出成书弹窗：平权故事线范围（当前故事线 / 仅当前章 / 全部故事线 / 指定故事线）与格式选择。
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

  String _scopeValueForBranch(String branchId) =>
      branchId == 'main' ? 'main' : 'branch:$branchId';

  @override
  void initState() {
    super.initState();
    final active = widget.workspace.chapterById(widget.activeChapterId);
    if (active != null) {
      _scope = _scopeValueForBranch(active.branchId);
    } else if (widget.workspace.branches.isNotEmpty) {
      _scope = 'all';
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final active = widget.workspace.chapterById(widget.activeChapterId);
    final activeBranchId = active?.branchId;
    final currentStorylineScope = activeBranchId != null
        ? _scopeValueForBranch(activeBranchId)
        : null;

    final scopeItems = <DropdownMenuItem<String>>[
      if (currentStorylineScope != null)
        DropdownMenuItem<String>(
          value: currentStorylineScope,
          child: Text(l10n.novelExportScopeCurrentStoryline),
        ),
      if (widget.activeChapterId != null)
        DropdownMenuItem<String>(
          value: 'chapter:${widget.activeChapterId}',
          child: Text(l10n.novelExportScopeCurrentChapter),
        ),
      DropdownMenuItem<String>(
        value: 'all',
        child: Text(l10n.novelExportScopeAll),
      ),
      if (currentStorylineScope != 'main')
        DropdownMenuItem<String>(
          value: 'main',
          child: Text(
            l10n.novelExportScopeStoryline(l10n.novelStorylineDefault),
            overflow: TextOverflow.ellipsis,
          ),
        ),
      for (final br in widget.workspace.branches)
        if (currentStorylineScope != 'branch:${br.id}')
          DropdownMenuItem<String>(
            value: 'branch:${br.id}',
            child: Text(
              l10n.novelExportScopeStoryline(br.title),
              overflow: TextOverflow.ellipsis,
            ),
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
            Align(
              alignment: Alignment.centerLeft,
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: YggSegmentedControl<String>(
                  value: _format,
                  onChanged: (String v) => setState(() => _format = v),
                  options: <YggSegmentedOption<String>>[
                    YggSegmentedOption<String>(
                      value: 'md',
                      label: l10n.novelExportFormatMd,
                      itemKey: const Key('novel-export-format-md'),
                    ),
                    YggSegmentedOption<String>(
                      value: 'epub',
                      label: l10n.novelExportFormatEpub,
                      itemKey: const Key('novel-export-format-epub'),
                    ),
                    YggSegmentedOption<String>(
                      value: 'txt',
                      label: l10n.novelExportFormatTxt,
                      itemKey: const Key('novel-export-format-txt'),
                    ),
                  ],
                ),
              ),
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
          icon: const Icon(YggIcons.exportFile, size: 15),
          label: Text(l10n.novelExportAction),
        ),
      ],
    );
  }
}
