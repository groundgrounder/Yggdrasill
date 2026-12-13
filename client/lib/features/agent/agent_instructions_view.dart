import 'dart:convert';

import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/agent_extensions_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

enum _InstructionScope { global, project }

/// 双层 `AGENTS.md` 纯文本编辑视图（全局指令 / 当前作品指令）。
class AgentInstructionsView extends StatefulWidget {
  const AgentInstructionsView({
    super.key,
    required this.gateway,
    required this.appDataDir,
    this.target,
    this.onWorkspaceMutated,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AgentProjectTarget? target;
  final VoidCallback? onWorkspaceMutated;

  @override
  State<AgentInstructionsView> createState() => _AgentInstructionsViewState();
}

class _AgentInstructionsViewState extends State<AgentInstructionsView> {
  final TextEditingController _globalCtrl = TextEditingController();
  final TextEditingController _projectCtrl = TextEditingController();

  _InstructionScope _scope = _InstructionScope.global;
  int _maxPromptBytes = 16 * 1024;
  bool _loading = true;
  bool _saving = false;
  String? _error;
  String? _statusMessage;

  TextEditingController get _activeCtrl =>
      _scope == _InstructionScope.global ? _globalCtrl : _projectCtrl;

  bool get _hasProject => widget.target != null;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _globalCtrl.dispose();
    _projectCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
      _statusMessage = null;
    });
    try {
      final raw = await widget.gateway.agentLoadInstructions(
        appDataDir: widget.appDataDir,
        target: widget.target,
      );
      final snap = AgentInstructionsSnapshot.fromJson(raw);
      if (!mounted) return;
      _globalCtrl.text = snap.globalContent;
      _projectCtrl.text = snap.projectContent ?? '';
      setState(() {
        _maxPromptBytes = snap.maxPromptBytes;
        _loading = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _loading = false;
      });
    }
  }

  Future<void> _save() async {
    if (_saving) return;
    if (_scope == _InstructionScope.project && !_hasProject) return;
    final l10n = AppLocalizations.of(context)!;
    setState(() {
      _saving = true;
      _error = null;
      _statusMessage = null;
    });
    try {
      final scopeName = _scope == _InstructionScope.global
          ? 'global'
          : 'project';
      await widget.gateway.agentSaveInstructions(
        appDataDir: widget.appDataDir,
        scope: scopeName,
        target: _scope == _InstructionScope.project ? widget.target : null,
        content: _activeCtrl.text,
      );
      if (!mounted) return;
      if (_scope == _InstructionScope.project) {
        widget.onWorkspaceMutated?.call();
      }
      setState(() {
        _saving = false;
        _statusMessage = l10n.agentExtSavedToast;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = err.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    final currentBytes = utf8.encode(_activeCtrl.text).length;
    final overLimit = currentBytes > _maxPromptBytes;
    final usedKb = (currentBytes / 1024).toStringAsFixed(1);
    final limitKb = (_maxPromptBytes / 1024).round();
    final editingDisabled = _scope == _InstructionScope.project && !_hasProject;

    return Column(
      key: const Key('agent-ext-instructions-view'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: Wrap(
            spacing: 10,
            runSpacing: 8,
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              YggSegmentedControl<_InstructionScope>(
                compact: true,
                value: _scope,
                onChanged: (_InstructionScope next) {
                  setState(() {
                    _scope = next;
                    _statusMessage = null;
                    _error = null;
                  });
                },
                options: <YggSegmentedOption<_InstructionScope>>[
                  YggSegmentedOption<_InstructionScope>(
                    value: _InstructionScope.global,
                    label: l10n.agentExtScopeGlobalTab,
                    itemKey: const Key('agent-ext-scope-global'),
                  ),
                  YggSegmentedOption<_InstructionScope>(
                    value: _InstructionScope.project,
                    label: l10n.agentExtScopeProjectTab,
                    itemKey: const Key('agent-ext-scope-project'),
                  ),
                ],
              ),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  YggPill(
                    key: const Key('agent-ext-instructions-size'),
                    label: l10n.agentExtInstructionsSizeMeta(usedKb, limitKb),
                    foreground: overLimit
                        ? tokens.semanticWarning
                        : tokens.inkSecondary,
                    background: overLimit
                        ? tokens.semanticWarningSoft
                        : tokens.surfaceSubtle,
                  ),
                  const SizedBox(width: 6),
                  YggChromeIconButton(
                    key: const Key('agent-ext-instructions-refresh'),
                    icon: YggIcons.refresh,
                    tooltip: l10n.ideExplorerRefreshTooltip,
                    size: 28,
                    iconSize: 14,
                    onPressed: _loading || _saving ? null : _load,
                  ),
                ],
              ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
          child: Text(
            editingDisabled
                ? l10n.agentExtNoProjectNotice
                : (_scope == _InstructionScope.global
                      ? l10n.agentExtGlobalDesc
                      : l10n.agentExtProjectDesc),
            style: Theme.of(
              context,
            ).textTheme.labelSmall?.copyWith(color: tokens.inkSecondary),
          ),
        ),
        if (overLimit && !editingDisabled)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Container(
              key: const Key('agent-ext-instructions-truncate-warn'),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              decoration: BoxDecoration(
                color: tokens.semanticWarningSoft,
                borderRadius: BorderRadius.circular(YggRadii.sm),
              ),
              child: Text(
                l10n.agentExtInstructionsTruncateWarn,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.semanticWarning,
                  height: 1.4,
                ),
              ),
            ),
          ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Text(
              _error!,
              style: Theme.of(
                context,
              ).textTheme.labelSmall?.copyWith(color: tokens.semanticError),
            ),
          ),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
            child: _loading
                ? Center(
                    child: CircularProgressIndicator(
                      color: tokens.accentPrimary,
                    ),
                  )
                : Container(
                    decoration: BoxDecoration(
                      color: tokens.surface,
                      borderRadius: BorderRadius.circular(YggRadii.sm),
                      border: Border.all(color: tokens.borderSubtle),
                    ),
                    child: TextField(
                      key: const Key('agent-ext-instructions-editor'),
                      controller: _activeCtrl,
                      readOnly: editingDisabled,
                      expands: true,
                      maxLines: null,
                      minLines: null,
                      textAlignVertical: TextAlignVertical.top,
                      onChanged: (_) => setState(() => _statusMessage = null),
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        fontSize: 13.5,
                        height: 1.6,
                        color: tokens.inkPrimary,
                      ),
                      decoration: InputDecoration(
                        hintText: l10n.agentExtInstructionsHint,
                        hintStyle: Theme.of(context).textTheme.bodyMedium
                            ?.copyWith(
                              fontSize: 13.5,
                              height: 1.6,
                              color: tokens.inkTertiary,
                            ),
                        border: InputBorder.none,
                        enabledBorder: InputBorder.none,
                        focusedBorder: InputBorder.none,
                        contentPadding: const EdgeInsets.all(12),
                      ),
                    ),
                  ),
          ),
        ),
        Divider(height: 1, color: tokens.borderSubtle),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 10),
          child: Row(
            children: <Widget>[
              if (_statusMessage != null)
                Text(
                  _statusMessage!,
                  key: const Key('agent-ext-instructions-status'),
                  style: Theme.of(
                    context,
                  ).textTheme.labelSmall?.copyWith(color: tokens.inkSecondary),
                ),
              const Spacer(),
              FilledButton.icon(
                key: const Key('agent-ext-save-instructions-btn'),
                onPressed: _saving || _loading || editingDisabled
                    ? null
                    : _save,
                icon: const Icon(YggIcons.save, size: 14),
                label: Text(l10n.commonSave),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
