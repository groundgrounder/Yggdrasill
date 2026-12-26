import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/agent_extensions_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 单项技能的查看与编辑视图：
/// - 内置技能：高级开关关闭时严格只读（零保存/编辑按钮），开启后支持编辑覆写、查看官方版本与恢复默认；
/// - 自定义技能：支持编辑 `SKILL.md`、管理 `references/` 文件与删除整项技能。
class AgentSkillDetailView extends StatefulWidget {
  const AgentSkillDetailView({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.skill,
    required this.displayTitle,
    required this.allowEditBuiltinSkills,
    required this.onBack,
    required this.onChanged,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AgentExtensionSkillItem skill;
  final String displayTitle;
  final bool allowEditBuiltinSkills;
  final VoidCallback onBack;
  final VoidCallback onChanged;

  @override
  State<AgentSkillDetailView> createState() => _AgentSkillDetailViewState();
}

class _AgentSkillDetailViewState extends State<AgentSkillDetailView> {
  final TextEditingController _editorCtrl = TextEditingController();
  final ScrollController _fileChipScrollCtrl = ScrollController();

  AgentSkillFileView? _fileView;
  String? _activeRefPath; // null => SKILL.md
  bool _viewingOfficial = false;
  bool _loading = true;
  bool _saving = false;
  bool _dirty = false;
  String? _error;
  String? _statusMessage;

  bool get _isBuiltin => widget.skill.isBuiltin;

  bool get _canEdit {
    if (_isBuiltin) {
      return (_fileView?.allowEditBuiltinSkills ??
              widget.allowEditBuiltinSkills) &&
          !_viewingOfficial;
    }
    return true;
  }

  @override
  void initState() {
    super.initState();
    _loadFile();
  }

  @override
  void dispose() {
    _editorCtrl.dispose();
    _fileChipScrollCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadFile({String? refPath, bool? officialOnly}) async {
    final nextRef = refPath;
    final nextOfficial = officialOnly ?? _viewingOfficial;
    setState(() {
      _loading = true;
      _error = null;
      _statusMessage = null;
      _activeRefPath = nextRef;
      _viewingOfficial = nextOfficial;
    });
    try {
      final raw = await widget.gateway.agentReadSkillFile(
        appDataDir: widget.appDataDir,
        skillId: widget.skill.id,
        referencePath: nextRef,
        officialOnly: _isBuiltin && nextOfficial,
      );
      final parsed = AgentSkillFileView.fromJson(raw);
      if (!mounted) return;
      _editorCtrl.text = parsed.content;
      setState(() {
        _fileView = parsed;
        _dirty = false;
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

  Future<void> _saveCurrentFile() async {
    if (!_canEdit || _saving) return;
    final l10n = AppLocalizations.of(context)!;
    final relPath = _activeRefPath ?? 'SKILL.md';
    setState(() {
      _saving = true;
      _error = null;
      _statusMessage = null;
    });
    try {
      if (_isBuiltin) {
        await widget.gateway.agentSaveBuiltinOverrideFile(
          appDataDir: widget.appDataDir,
          skillId: widget.skill.id,
          relPath: relPath,
          content: _editorCtrl.text,
        );
      } else {
        await widget.gateway.agentSaveCustomSkillFile(
          appDataDir: widget.appDataDir,
          skillId: widget.skill.id,
          relPath: relPath,
          content: _editorCtrl.text,
        );
      }
      if (!mounted) return;
      widget.onChanged();
      await _loadFile(refPath: _activeRefPath, officialOnly: false);
      if (!mounted) return;
      setState(() {
        _saving = false;
        _dirty = false;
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

  Future<void> _resetBuiltinDefault() async {
    final l10n = AppLocalizations.of(context)!;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: Text(l10n.agentExtResetConfirmTitle),
        content: Text(l10n.agentExtResetConfirmBody),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            key: const Key('agent-ext-reset-confirm-btn'),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(l10n.commonConfirm),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.gateway.agentResetBuiltinOverride(
        appDataDir: widget.appDataDir,
        skillId: widget.skill.id,
      );
      if (!mounted) return;
      widget.onChanged();
      await _loadFile(refPath: _activeRefPath, officialOnly: false);
      if (!mounted) return;
      setState(() {
        _saving = false;
        _statusMessage = l10n.agentExtResetDoneToast;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = err.toString();
      });
    }
  }

  Future<void> _addCustomReference() async {
    final l10n = AppLocalizations.of(context)!;
    final chosen = await showDialog<String>(
      context: context,
      builder: (BuildContext ctx) => const _NewReferenceDialog(),
    );
    if (chosen == null || chosen.isEmpty || !mounted) return;
    final normalized = chosen.startsWith('references/')
        ? chosen
        : 'references/$chosen';
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.gateway.agentSaveCustomSkillFile(
        appDataDir: widget.appDataDir,
        skillId: widget.skill.id,
        relPath: normalized,
        content: '# ${normalized.split('/').last}\n\n',
      );
      if (!mounted) return;
      widget.onChanged();
      await _loadFile(refPath: normalized, officialOnly: false);
      if (!mounted) return;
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

  Future<void> _deleteCurrentReference() async {
    final ref = _activeRefPath;
    if (ref == null || _isBuiltin) return;
    final l10n = AppLocalizations.of(context)!;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.gateway.agentDeleteCustomSkillReference(
        appDataDir: widget.appDataDir,
        skillId: widget.skill.id,
        referencePath: ref,
      );
      if (!mounted) return;
      widget.onChanged();
      await _loadFile(refPath: null, officialOnly: false);
      if (!mounted) return;
      setState(() {
        _saving = false;
        _statusMessage = l10n.agentExtDeletedToast;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = err.toString();
      });
    }
  }

  Future<void> _deleteCustomSkill() async {
    if (_isBuiltin) return;
    final l10n = AppLocalizations.of(context)!;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: Text(l10n.agentExtDeleteSkillConfirmTitle),
        content: Text(l10n.agentExtDeleteSkillConfirmBody(widget.displayTitle)),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            key: const Key('agent-ext-delete-skill-confirm'),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(l10n.commonConfirm),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.gateway.agentDeleteCustomSkill(
        appDataDir: widget.appDataDir,
        skillId: widget.skill.id,
      );
      if (!mounted) return;
      widget.onChanged();
      widget.onBack();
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
    final view = _fileView;
    final references = view?.references ?? widget.skill.references;
    final overridden = view?.overridden ?? widget.skill.overridden;
    final overrideActive = view?.overrideActive ?? widget.skill.overrideActive;
    final officialUpdated =
        view?.officialUpdated ?? widget.skill.officialUpdated;
    final allowEdit =
        view?.allowEditBuiltinSkills ?? widget.allowEditBuiltinSkills;

    return Column(
      key: Key('agent-ext-detail-${widget.skill.id}'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 8),
          child: Row(
            children: <Widget>[
              YggChromeIconButton(
                key: const Key('agent-ext-detail-back'),
                icon: YggIcons.chevronLeft,
                tooltip: l10n.commonBack,
                size: 28,
                iconSize: 15,
                onPressed: widget.onBack,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      widget.displayTitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.titleSmall?.copyWith(
                        color: tokens.inkPrimary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (!_isBuiltin)
                      Text(
                        widget.skill.id,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: yggMonoTextStyle(
                          base: Theme.of(context).textTheme.labelSmall,
                          platform: Theme.of(context).platform,
                          fontSize: 11,
                          color: tokens.inkTertiary,
                        ),
                      ),
                  ],
                ),
              ),
              if (_isBuiltin && !allowEdit)
                YggPill(
                  label: l10n.agentExtReadonlyBadge,
                  foreground: tokens.inkSecondary,
                  background: tokens.surfaceSubtle,
                )
              else if (_isBuiltin && _viewingOfficial)
                YggPill(
                  label: l10n.agentExtOfficialViewBadge,
                  foreground: tokens.inkSecondary,
                  background: tokens.surfaceSubtle,
                )
              else if (_isBuiltin && officialUpdated)
                YggPill(
                  label: l10n.agentExtOfficialUpdatedBadge,
                  foreground: tokens.semanticWarning,
                  background: tokens.semanticWarningSoft,
                )
              else if (_isBuiltin && overrideActive)
                YggPill(
                  label: l10n.agentExtOverriddenBadge,
                  foreground: tokens.inkPrimary,
                  background: tokens.accentPrimarySoft,
                ),
            ],
          ),
        ),
        // 文件切换条：SKILL.md + references/
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 0, 14, 8),
          child: ScrollConfiguration(
            behavior: ScrollConfiguration.of(
              context,
            ).copyWith(scrollbars: false),
            child: SingleChildScrollView(
              controller: _fileChipScrollCtrl,
              primary: false,
              scrollDirection: Axis.horizontal,
              child: Row(
                children: <Widget>[
                  _FileChip(
                    chipKey: const Key('agent-ext-file-SKILL.md'),
                    label: 'SKILL.md',
                    selected: _activeRefPath == null,
                    onTap: () => _loadFile(
                      refPath: null,
                      officialOnly: _viewingOfficial,
                    ),
                  ),
                  for (final ref in references) ...<Widget>[
                    const SizedBox(width: 6),
                    _FileChip(
                      chipKey: Key('agent-ext-file-$ref'),
                      label: ref.startsWith('references/')
                          ? ref.substring('references/'.length)
                          : ref,
                      selected: _activeRefPath == ref,
                      onTap: () => _loadFile(
                        refPath: ref,
                        officialOnly: _viewingOfficial,
                      ),
                    ),
                  ],
                  if (!_isBuiltin) ...<Widget>[
                    const SizedBox(width: 8),
                    TextButton.icon(
                      key: const Key('agent-ext-add-ref-btn'),
                      onPressed: _saving ? null : _addCustomReference,
                      icon: const Icon(YggIcons.plus, size: 13.5),
                      label: Text(l10n.agentExtAddRefAction),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
        if (_isBuiltin && !allowEdit)
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 0, 14, 8),
            child: Container(
              key: const Key('agent-ext-readonly-notice'),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              decoration: BoxDecoration(
                color: tokens.surfaceSubtle,
                borderRadius: BorderRadius.circular(YggRadii.sm),
              ),
              child: Text(
                l10n.agentExtReadonlyNotice,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.inkSecondary,
                  height: 1.4,
                ),
              ),
            ),
          )
        else if (_isBuiltin && officialUpdated)
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 0, 14, 8),
            child: Container(
              key: const Key('agent-ext-official-updated-notice'),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              decoration: BoxDecoration(
                color: tokens.semanticWarningSoft,
                borderRadius: BorderRadius.circular(YggRadii.sm),
              ),
              child: Text(
                l10n.agentExtOfficialUpdatedNotice,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.semanticWarning,
                  height: 1.4,
                ),
              ),
            ),
          ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 0, 14, 8),
            child: Text(
              _error!,
              style: Theme.of(
                context,
              ).textTheme.labelSmall?.copyWith(color: tokens.semanticError),
            ),
          ),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(14, 0, 14, 10),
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
                      key: const Key('agent-ext-skill-editor'),
                      controller: _editorCtrl,
                      readOnly: !_canEdit,
                      expands: true,
                      maxLines: null,
                      minLines: null,
                      textAlignVertical: TextAlignVertical.top,
                      onChanged: (_) {
                        if (!_dirty && _canEdit) {
                          setState(() {
                            _dirty = true;
                            _statusMessage = null;
                          });
                        }
                      },
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        fontSize: 13.5,
                        height: 1.6,
                        color: tokens.inkPrimary,
                      ),
                      decoration: const InputDecoration(
                        border: InputBorder.none,
                        enabledBorder: InputBorder.none,
                        focusedBorder: InputBorder.none,
                        contentPadding: EdgeInsets.all(12),
                      ),
                    ),
                  ),
          ),
        ),
        Divider(height: 1, color: tokens.borderSubtle),
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 8, 14, 10),
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              Wrap(
                spacing: 8,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  if (_isBuiltin && overridden && allowEdit)
                    TextButton.icon(
                      key: const Key('agent-ext-toggle-official-btn'),
                      onPressed: _saving
                          ? null
                          : () => _loadFile(
                              refPath: _activeRefPath,
                              officialOnly: !_viewingOfficial,
                            ),
                      icon: const Icon(YggIcons.preview, size: 14),
                      label: Text(
                        _viewingOfficial
                            ? l10n.agentExtBackToEditedAction
                            : l10n.agentExtViewOfficialAction,
                      ),
                    ),
                  if (_isBuiltin && overridden)
                    TextButton.icon(
                      key: const Key('agent-ext-reset-default-btn'),
                      onPressed: _saving ? null : _resetBuiltinDefault,
                      icon: const Icon(YggIcons.resetDefault, size: 14),
                      label: Text(l10n.agentExtResetDefaultAction),
                    ),
                  if (!_isBuiltin)
                    TextButton.icon(
                      key: const Key('agent-ext-delete-skill-btn'),
                      style: TextButton.styleFrom(
                        foregroundColor: tokens.semanticError,
                      ),
                      onPressed: _saving ? null : _deleteCustomSkill,
                      icon: const Icon(YggIcons.trash, size: 14),
                      label: Text(l10n.agentExtDeleteSkillAction),
                    ),
                  if (!_isBuiltin && _activeRefPath != null)
                    TextButton.icon(
                      key: const Key('agent-ext-delete-ref-btn'),
                      style: TextButton.styleFrom(
                        foregroundColor: tokens.semanticError,
                      ),
                      onPressed: _saving ? null : _deleteCurrentReference,
                      icon: const Icon(YggIcons.fileMinus, size: 14),
                      label: Text(l10n.agentExtDeleteRefAction),
                    ),
                ],
              ),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (_statusMessage != null) ...<Widget>[
                    Text(
                      _statusMessage!,
                      key: const Key('agent-ext-detail-status'),
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkSecondary,
                      ),
                    ),
                    const SizedBox(width: 10),
                  ],
                  if (_canEdit)
                    FilledButton.icon(
                      key: const Key('agent-ext-save-skill-btn'),
                      onPressed: _saving ? null : _saveCurrentFile,
                      icon: const Icon(YggIcons.save, size: 14),
                      label: Text(l10n.commonSave),
                    ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _FileChip extends StatelessWidget {
  const _FileChip({
    required this.chipKey,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final Key chipKey;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Material(
      color: selected ? tokens.accentPrimarySoft : tokens.surfaceSubtle,
      borderRadius: BorderRadius.circular(YggRadii.sm),
      child: InkWell(
        key: chipKey,
        borderRadius: BorderRadius.circular(YggRadii.sm),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          child: Text(
            label,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              fontSize: 11.5,
              color: selected ? tokens.accentPrimary : tokens.inkSecondary,
              fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
            ),
          ),
        ),
      ),
    );
  }
}

class _NewReferenceDialog extends StatefulWidget {
  const _NewReferenceDialog();

  @override
  State<_NewReferenceDialog> createState() => _NewReferenceDialogState();
}

class _NewReferenceDialogState extends State<_NewReferenceDialog> {
  final TextEditingController _pathCtrl = TextEditingController(
    text: 'references/',
  );

  @override
  void dispose() {
    _pathCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return AlertDialog(
      title: Text(l10n.agentExtAddRefAction),
      content: TextField(
        key: const Key('agent-ext-new-ref-input'),
        controller: _pathCtrl,
        autofocus: true,
        decoration: InputDecoration(
          labelText: l10n.agentExtRefPathLabel,
          hintText: l10n.agentExtRefPathHint,
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.commonCancel),
        ),
        FilledButton(
          key: const Key('agent-ext-new-ref-confirm'),
          onPressed: () => Navigator.of(context).pop(_pathCtrl.text.trim()),
          child: Text(l10n.commonConfirm),
        ),
      ],
    );
  }
}
