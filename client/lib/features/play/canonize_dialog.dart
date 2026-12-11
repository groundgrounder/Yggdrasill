import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';

/// 外部 `.jsonl` 聊天记录合流弹窗：选择文件 → 预览提取结果与补丁列表 → 确认应用。
class CanonizeChatDialog extends StatefulWidget {
  const CanonizeChatDialog({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.worldId,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final String worldId;

  @override
  State<CanonizeChatDialog> createState() => _CanonizeChatDialogState();
}

class _CanonizeChatDialogState extends State<CanonizeChatDialog> {
  final TextEditingController _planIdCtrl = TextEditingController();
  String? _jsonlText;
  String? _fileName;
  CanonizeResultModel? _preview;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _planIdCtrl.dispose();
    super.dispose();
  }

  Future<void> _pickFile() async {
    final picked = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: const <String>['jsonl', 'txt'],
    );
    if (picked.isEmpty) return;
    final path = picked.first.path;
    if (path == null) return;
    final content = await File(path).readAsString();
    setState(() {
      _jsonlText = content;
      _fileName = picked.first.name;
      _error = null;
    });
    await _runPreview();
  }

  Future<void> _runPreview() async {
    final text = _jsonlText;
    if (text == null || text.trim().isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final raw = await widget.gateway.packageCanonizeChat(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chatJsonlText: text,
        apply: false,
        planId: _planIdCtrl.text.trim().isEmpty
            ? null
            : _planIdCtrl.text.trim(),
      );
      final parsed = CanonizeResultModel.parse(raw);
      if (!mounted) return;
      setState(() {
        _preview = parsed;
        if (!parsed.ok && parsed.warnings.isNotEmpty) {
          _error = parsed.warnings.join('\n');
        }
      });
    } catch (err) {
      if (mounted) setState(() => _error = err.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _applyCanonize() async {
    final text = _jsonlText;
    if (text == null || _busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final raw = await widget.gateway.packageCanonizeChat(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chatJsonlText: text,
        apply: true,
        planId: _planIdCtrl.text.trim().isEmpty
            ? null
            : _planIdCtrl.text.trim(),
      );
      final parsed = CanonizeResultModel.parse(raw);
      if (!mounted) return;
      if (!parsed.ok) {
        setState(() {
          _error = parsed.warnings.join('\n');
          _busy = false;
        });
        return;
      }
      Navigator.of(context).pop(parsed);
    } catch (err) {
      if (mounted) {
        setState(() {
          _error = err.toString();
          _busy = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return AlertDialog(
      title: Text(l10n.canonizeDialogTitle),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Text(
                l10n.canonizeDialogSubtitle,
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: YggSpacing.md),
              OutlinedButton.icon(
                onPressed: _busy ? null : _pickFile,
                icon: const Icon(YggIcons.importFile, size: 16),
                label: Text(_fileName ?? l10n.canonizePickFileAction),
              ),
              const SizedBox(height: YggSpacing.md),
              TextField(
                controller: _planIdCtrl,
                decoration: InputDecoration(
                  labelText: l10n.canonizePlanIdLabel,
                  hintText: l10n.canonizePlanIdHint,
                  border: const OutlineInputBorder(),
                ),
              ),
              if (_busy) ...<Widget>[
                const SizedBox(height: YggSpacing.md),
                const LinearProgressIndicator(),
              ],
              if (_error != null) ...<Widget>[
                const SizedBox(height: YggSpacing.md),
                Text(
                  _error!,
                  style: Theme.of(
                    context,
                  ).textTheme.bodySmall?.copyWith(color: tokens.semanticError),
                ),
              ],
              if (_preview != null && _preview!.ok) ...<Widget>[
                const SizedBox(height: YggSpacing.md),
                Container(
                  padding: const EdgeInsets.all(YggSpacing.sm + 4),
                  decoration: BoxDecoration(
                    color: tokens.surfaceSubtle,
                    borderRadius: BorderRadius.circular(YggRadii.md),
                    border: Border.all(color: tokens.borderSubtle),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        l10n.canonizePreviewSummary(
                          _preview!.floorCount,
                          _preview!.yggFloorCount,
                          _preview!.turnCount,
                        ),
                        style: Theme.of(context).textTheme.labelLarge,
                      ),
                      const SizedBox(height: YggSpacing.sm),
                      Text(
                        l10n.canonizePatchedFilesTitle(
                          _preview!.patchedFiles.length,
                        ),
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      const SizedBox(height: YggSpacing.xs),
                      for (final file in _preview!.patchedFiles.take(8))
                        Text(
                          '• $file',
                          style: yggMonoTextStyle(
                            platform: Theme.of(context).platform,
                            fontSize: 11.5,
                          ),
                        ),
                      for (final w in _preview!.warnings) ...<Widget>[
                        const SizedBox(height: 4),
                        Text(
                          w,
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(color: tokens.semanticWarning),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: _busy ? null : () => Navigator.of(context).pop(),
          child: Text(l10n.commonCancel),
        ),
        FilledButton(
          onPressed: (_busy || _preview == null || !_preview!.ok)
              ? null
              : _applyCanonize,
          child: Text(l10n.canonizeApplyAction),
        ),
      ],
    );
  }
}
