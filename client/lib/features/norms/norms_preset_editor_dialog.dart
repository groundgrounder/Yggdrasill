import 'dart:convert';

import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/norms_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import 'st_preset_import_dialog.dart';

/// 纯文本创作规范 / 文风 / 旁白预设管理与编辑弹窗（桌面 Dialog + 移动底栏自适应）。
class NormsPresetEditorDialog extends StatefulWidget {
  const NormsPresetEditorDialog({
    super.key,
    required this.gateway,
    required this.appDataDir,
    this.worldId,
    this.localRoot,
    this.initialCategory = kNormsCategoryText,
    this.initialOverview,
    this.initialSettings,
    this.pickStPresetFile,
    this.onOverviewChanged,
    this.onImportViewChanged,
    this.asDialog = true,
    this.embedded = false,
    this.onClose,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final String? worldId;
  final String? localRoot;
  final String initialCategory;
  final NormsOverviewModel? initialOverview;
  final AppSettings? initialSettings;
  @visibleForTesting
  final Future<StPresetPickedFile?> Function()? pickStPresetFile;
  final ValueChanged<NormsOverviewModel>? onOverviewChanged;
  final ValueChanged<bool>? onImportViewChanged;
  final bool asDialog;
  final bool embedded;
  final VoidCallback? onClose;

  @override
  State<NormsPresetEditorDialog> createState() =>
      _NormsPresetEditorDialogState();
}

class _NormsPresetEditorDialogState extends State<NormsPresetEditorDialog> {
  late String _category;
  NormsOverviewModel? _overview;
  bool _loading = true;
  bool _saving = false;
  String? _error;
  String? _statusNotice;

  // 当前编辑态（null 表示列表浏览态，非 null 表示新建/编辑表单态）
  bool _editing = false;
  bool _isNew = false;
  String _editScope = 'project';
  String? _originalName;
  StPresetPickedFile? _pendingImportFile;

  final TextEditingController _nameCtrl = TextEditingController();
  final TextEditingController _titleCtrl = TextEditingController();
  final TextEditingController _summaryCtrl = TextEditingController();
  final TextEditingController _povCtrl = TextEditingController();
  final TextEditingController _lengthCtrl = TextEditingController();
  final TextEditingController _narratorNameCtrl = TextEditingController();
  final TextEditingController _narratorRoleCtrl = TextEditingController();
  final TextEditingController _narratorTraitsCtrl = TextEditingController();
  final TextEditingController _narratorVoiceCtrl = TextEditingController();
  final TextEditingController _bodyCtrl = TextEditingController();

  // 当前选中的只读内置预设（用于右侧/下方预览正文）
  NormPresetModel? _previewPreset;

  @override
  void initState() {
    super.initState();
    _category = kNormsCategories.contains(widget.initialCategory)
        ? widget.initialCategory
        : kNormsCategoryText;
    if (widget.initialOverview != null) {
      _overview = widget.initialOverview;
      _loading = false;
    }
    _loadOverview();
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _titleCtrl.dispose();
    _summaryCtrl.dispose();
    _povCtrl.dispose();
    _lengthCtrl.dispose();
    _narratorNameCtrl.dispose();
    _narratorRoleCtrl.dispose();
    _narratorTraitsCtrl.dispose();
    _narratorVoiceCtrl.dispose();
    _bodyCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadOverview() async {
    try {
      final raw = await widget.gateway.normsLoadOverview(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        localRoot: widget.localRoot,
      );
      if (!mounted) return;
      final parsed = NormsOverviewModel.parse(raw);
      setState(() {
        _overview = parsed;
        _loading = false;
        _error = null;
      });
      widget.onOverviewChanged?.call(parsed);
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = err.toString();
      });
    }
  }

  String _categoryLabel(AppLocalizations l10n, String cat) {
    switch (cat) {
      case kNormsCategoryStyle:
        return l10n.normsCategoryStyle;
      case kNormsCategoryNarrator:
        return l10n.normsCategoryNarrator;
      default:
        return l10n.normsCategoryText;
    }
  }

  String _scopeLabel(AppLocalizations l10n, String source) {
    switch (source) {
      case 'builtin':
        return l10n.normsScopeBuiltin;
      case 'global':
        return l10n.normsScopeGlobal;
      default:
        return l10n.normsScopeProject;
    }
  }

  void _clearFormFields() {
    _nameCtrl.clear();
    _titleCtrl.clear();
    _summaryCtrl.clear();
    _povCtrl.clear();
    _lengthCtrl.clear();
    _narratorNameCtrl.clear();
    _narratorRoleCtrl.clear();
    _narratorTraitsCtrl.clear();
    _narratorVoiceCtrl.clear();
    _bodyCtrl.clear();
  }

  void _startNewPreset({NormPresetModel? fromPreset}) {
    final overview = _overview;
    _clearFormFields();
    final canProject = overview?.projectScopeAvailable == true;
    _editScope = canProject ? 'project' : 'global';
    _isNew = true;
    _originalName = null;
    if (fromPreset != null) {
      final locale = Localizations.localeOf(context);
      _nameCtrl.text = '';
      _titleCtrl.text = fromPreset.localizedTitle(locale);
      _summaryCtrl.text = fromPreset.localizedSummary(locale);
      _povCtrl.text = fromPreset.pov;
      _lengthCtrl.text = fromPreset.length;
      _narratorNameCtrl.text = fromPreset.localizedNarratorName(locale);
      _narratorRoleCtrl.text = fromPreset.localizedNarratorRole(locale);
      _narratorTraitsCtrl.text = fromPreset.localizedNarratorTraits(locale);
      _narratorVoiceCtrl.text = fromPreset.localizedNarratorVoice(locale);
      _bodyCtrl.text = fromPreset.localizedBody(locale);
    }
    setState(() {
      _editing = true;
      _previewPreset = null;
      _error = null;
      _statusNotice = null;
    });
  }

  void _startEditPreset(NormPresetModel preset) {
    if (preset.readonly) {
      _startNewPreset(fromPreset: preset);
      return;
    }
    _clearFormFields();
    _editScope = preset.isGlobal ? 'global' : 'project';
    _isNew = false;
    _originalName = preset.name;
    _nameCtrl.text = preset.name;
    _titleCtrl.text = preset.meta[kNormsMetaTitle]?.toString() ?? '';
    _summaryCtrl.text = preset.meta[kNormsMetaSummary]?.toString() ?? '';
    _povCtrl.text = preset.pov;
    _lengthCtrl.text = preset.length;
    _narratorNameCtrl.text = preset.narratorName;
    _narratorRoleCtrl.text = preset.narratorRole;
    _narratorTraitsCtrl.text = preset.narratorTraits;
    _narratorVoiceCtrl.text = preset.narratorVoice;
    _bodyCtrl.text = preset.body;
    setState(() {
      _editing = true;
      _previewPreset = null;
      _error = null;
      _statusNotice = null;
    });
  }

  Future<void> _openStPresetImport(AppLocalizations l10n) async {
    final picked = await pickStPresetJsonFile(
      overridePicker: widget.pickStPresetFile,
      dialogTitle: l10n.normsImportStAction,
    );
    if (!mounted || picked == null) return;
    setState(() {
      _pendingImportFile = picked;
      _error = null;
      _statusNotice = null;
    });
    widget.onImportViewChanged?.call(true);
  }

  void _closeEmbeddedImport() {
    if (!mounted) return;
    setState(() => _pendingImportFile = null);
    widget.onImportViewChanged?.call(false);
  }

  void _handleEmbeddedImportSaved(
    AppLocalizations l10n,
    NormsOverviewModel imported,
  ) {
    if (!mounted) return;
    setState(() {
      _pendingImportFile = null;
      _overview = imported;
      _error = null;
      _statusNotice = l10n.normsSavedNotice;
    });
    widget.onImportViewChanged?.call(false);
    widget.onOverviewChanged?.call(imported);
  }

  Future<void> _copyBuiltinDraft(NormPresetModel preset) async {
    try {
      await widget.gateway.normsExportBuiltinMarkdown(
        category: preset.category,
        nameOrId: preset.name,
      );
    } catch (_) {
      // 回退直接使用已加载底稿字段。
    }
    if (!mounted) return;
    _startNewPreset(fromPreset: preset);
  }

  Map<String, String> _collectMeta() {
    final meta = <String, String>{};
    if (_category == kNormsCategoryNarrator) {
      if (_narratorNameCtrl.text.trim().isNotEmpty) {
        meta[kNormsMetaNarratorName] = _narratorNameCtrl.text.trim();
      }
      if (_narratorRoleCtrl.text.trim().isNotEmpty) {
        meta[kNormsMetaNarratorRole] = _narratorRoleCtrl.text.trim();
      }
      if (_narratorTraitsCtrl.text.trim().isNotEmpty) {
        meta[kNormsMetaNarratorTraits] = _narratorTraitsCtrl.text.trim();
      }
      if (_narratorVoiceCtrl.text.trim().isNotEmpty) {
        meta[kNormsMetaNarratorVoice] = _narratorVoiceCtrl.text.trim();
      }
    } else {
      if (_titleCtrl.text.trim().isNotEmpty) {
        meta[kNormsMetaTitle] = _titleCtrl.text.trim();
      }
      if (_summaryCtrl.text.trim().isNotEmpty) {
        meta[kNormsMetaSummary] = _summaryCtrl.text.trim();
      }
      if (_category == kNormsCategoryStyle) {
        if (_povCtrl.text.trim().isNotEmpty) {
          meta[kNormsMetaPov] = _povCtrl.text.trim();
        }
        if (_lengthCtrl.text.trim().isNotEmpty) {
          meta[kNormsMetaLength] = _lengthCtrl.text.trim();
        }
      }
    }
    return meta;
  }

  Future<void> _savePreset(AppLocalizations l10n) async {
    final name = _isNew ? _nameCtrl.text.trim() : (_originalName ?? '').trim();
    if (name.isEmpty) {
      setState(() => _error = l10n.normsNameRequired);
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
      _statusNotice = null;
    });
    try {
      final raw = await widget.gateway.normsSavePreset(
        appDataDir: widget.appDataDir,
        scope: _editScope,
        worldId: widget.worldId,
        localRoot: widget.localRoot,
        category: _category,
        name: name,
        metaJson: jsonEncode(_collectMeta()),
        body: _bodyCtrl.text.trim(),
      );
      if (!mounted) return;
      final parsed = NormsOverviewModel.parse(raw);
      setState(() {
        _overview = parsed;
        _saving = false;
        _editing = false;
        _statusNotice = l10n.normsSavedNotice;
      });
      widget.onOverviewChanged?.call(parsed);
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = err.toString();
      });
    }
  }

  Future<void> _deletePreset(
    AppLocalizations l10n,
    NormPresetModel preset,
  ) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: Text(l10n.normsDeleteConfirmTitle),
        content: Text(l10n.normsDeleteConfirmBody(preset.name)),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            key: const Key('norms-confirm-delete-btn'),
            style: FilledButton.styleFrom(
              backgroundColor: ctx.yggTokens.semanticError,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(l10n.normsActionDelete),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() {
      _saving = true;
      _error = null;
      _statusNotice = null;
    });
    try {
      final raw = await widget.gateway.normsDeletePreset(
        appDataDir: widget.appDataDir,
        scope: preset.isGlobal ? 'global' : 'project',
        worldId: widget.worldId,
        localRoot: widget.localRoot,
        category: preset.category,
        name: preset.name,
      );
      if (!mounted) return;
      final parsed = NormsOverviewModel.parse(raw);
      setState(() {
        _overview = parsed;
        _saving = false;
        if (_previewPreset?.name == preset.name &&
            _previewPreset?.source == preset.source) {
          _previewPreset = null;
        }
        _statusNotice = l10n.normsDeletedNotice;
      });
      widget.onOverviewChanged?.call(parsed);
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = err.toString();
      });
    }
  }

  Future<void> _updateProjectDefault(
    AppLocalizations l10n, {
    String? textNorms,
    String? stylePreset,
  }) async {
    final cur = _overview?.config ?? const NormsProjectConfigModel();
    setState(() {
      _saving = true;
      _error = null;
      _statusNotice = null;
    });
    try {
      final raw = await widget.gateway.normsUpdateProjectConfig(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        localRoot: widget.localRoot,
        textNorms: textNorms ?? cur.textNorms,
        stylePreset: stylePreset ?? cur.stylePreset,
      );
      if (!mounted) return;
      final parsed = NormsOverviewModel.parse(raw);
      setState(() {
        _overview = parsed;
        _saving = false;
        _statusNotice = l10n.normsProjectDefaultSaved;
      });
      widget.onOverviewChanged?.call(parsed);
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = err.toString();
      });
    }
  }

  Widget _buildProjectDefaultsCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    NormsOverviewModel overview,
  ) {
    if (!overview.projectScopeAvailable) {
      return Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: tokens.surfaceSubtle,
          borderRadius: BorderRadius.circular(YggRadii.md),
        ),
        child: Text(
          l10n.normsProjectUnavailable,
          style: Theme.of(
            context,
          ).textTheme.bodySmall?.copyWith(color: tokens.inkSecondary),
        ),
      );
    }

    final textOptions = <String>[
      kNormsOff,
      kNormsBuiltin,
      for (final p in overview.textNormsPresets)
        if (!p.isBuiltin) p.name,
    ];
    final styleOptions = <String>[
      kNormsStyleUnset,
      for (final p in overview.stylePresets) p.name,
    ];
    final curText = overview.config.textNorms;
    final curStyle = overview.config.stylePreset;
    if (!textOptions.contains(curText)) textOptions.add(curText);
    if (!styleOptions.contains(curStyle)) styleOptions.add(curStyle);

    return Container(
      key: const Key('norms-project-defaults-card'),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: tokens.surfaceSubtle,
        borderRadius: BorderRadius.circular(YggRadii.md),
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            l10n.normsProjectDefaultsTitle,
            style: Theme.of(context).textTheme.labelMedium?.copyWith(
              color: tokens.inkSecondary,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 10,
            runSpacing: 8,
            children: <Widget>[
              SizedBox(
                width: 220,
                child: KeyedSubtree(
                  key: ValueKey<String>('norms-default-text-$curText'),
                  child: DropdownButtonFormField<String>(
                    key: const Key('norms-default-text-dropdown'),
                    initialValue: curText,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: l10n.normsCategoryText,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                    items: <DropdownMenuItem<String>>[
                      for (final val in textOptions)
                        DropdownMenuItem<String>(
                          value: val,
                          child: Text(
                            val == kNormsOff
                                ? l10n.normsBindingOff
                                : (val == kNormsBuiltin
                                      ? l10n.normsBindingBuiltin
                                      : localizedPresetLabel(
                                          overview,
                                          kNormsCategoryText,
                                          val,
                                          Localizations.localeOf(context),
                                        )),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                    ],
                    onChanged: _saving
                        ? null
                        : (String? next) {
                            if (next != null) {
                              _updateProjectDefault(l10n, textNorms: next);
                            }
                          },
                  ),
                ),
              ),
              SizedBox(
                width: 220,
                child: KeyedSubtree(
                  key: ValueKey<String>('norms-default-style-$curStyle'),
                  child: DropdownButtonFormField<String>(
                    key: const Key('norms-default-style-dropdown'),
                    initialValue: curStyle,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: l10n.normsCategoryStyle,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                    items: <DropdownMenuItem<String>>[
                      for (final val in styleOptions)
                        DropdownMenuItem<String>(
                          value: val,
                          child: Text(
                            val == kNormsStyleUnset
                                ? l10n.normsBindingUnset
                                : localizedPresetLabel(
                                    overview,
                                    kNormsCategoryStyle,
                                    val,
                                    Localizations.localeOf(context),
                                  ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                    ],
                    onChanged: _saving
                        ? null
                        : (String? next) {
                            if (next != null) {
                              _updateProjectDefault(l10n, stylePreset: next);
                            }
                          },
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildEditorForm(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    NormsOverviewModel overview,
  ) {
    return Column(
      key: const Key('norms-preset-editor-form'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: TextField(
                key: const Key('norms-field-name'),
                controller: _nameCtrl,
                enabled: _isNew && !_saving,
                decoration: InputDecoration(
                  labelText: l10n.normsFieldName,
                  hintText: l10n.normsFieldNameHint,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
            ),
            if (_isNew && overview.projectScopeAvailable) ...<Widget>[
              const SizedBox(width: 10),
              SizedBox(
                width: 132,
                child: KeyedSubtree(
                  key: ValueKey<String>('norms-field-scope-$_editScope'),
                  child: DropdownButtonFormField<String>(
                    key: const Key('norms-field-scope'),
                    initialValue: _editScope,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: l10n.normsFieldScope,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                    items: <DropdownMenuItem<String>>[
                      DropdownMenuItem<String>(
                        value: 'project',
                        child: Text(l10n.normsScopeProject),
                      ),
                      DropdownMenuItem<String>(
                        value: 'global',
                        child: Text(l10n.normsScopeGlobal),
                      ),
                    ],
                    onChanged: _saving
                        ? null
                        : (String? next) {
                            if (next != null) setState(() => _editScope = next);
                          },
                  ),
                ),
              ),
            ],
          ],
        ),
        const SizedBox(height: 10),
        if (_category == kNormsCategoryNarrator) ...<Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: TextField(
                  controller: _narratorNameCtrl,
                  decoration: InputDecoration(
                    labelText: l10n.normsFieldNarratorName,
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _narratorRoleCtrl,
                  decoration: InputDecoration(
                    labelText: l10n.normsFieldNarratorRole,
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: <Widget>[
              Expanded(
                child: TextField(
                  controller: _narratorTraitsCtrl,
                  decoration: InputDecoration(
                    labelText: l10n.normsFieldNarratorTraits,
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _narratorVoiceCtrl,
                  decoration: InputDecoration(
                    labelText: l10n.normsFieldNarratorVoice,
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
            ],
          ),
        ] else ...<Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: TextField(
                  controller: _titleCtrl,
                  decoration: InputDecoration(
                    labelText: l10n.normsFieldTitle,
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
              if (_category == kNormsCategoryStyle) ...<Widget>[
                const SizedBox(width: 8),
                SizedBox(
                  width: 112,
                  child: TextField(
                    controller: _povCtrl,
                    decoration: InputDecoration(
                      labelText: l10n.normsFieldPov,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                SizedBox(
                  width: 112,
                  child: TextField(
                    controller: _lengthCtrl,
                    decoration: InputDecoration(
                      labelText: l10n.normsFieldLength,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _summaryCtrl,
            decoration: InputDecoration(
              labelText: l10n.normsFieldSummary,
              border: const OutlineInputBorder(),
              isDense: true,
            ),
          ),
        ],
        const SizedBox(height: 10),
        TextField(
          key: const Key('norms-field-body'),
          controller: _bodyCtrl,
          minLines: 5,
          maxLines: 10,
          decoration: InputDecoration(
            labelText: l10n.normsFieldBody,
            hintText: l10n.normsFieldBodyHint,
            alignLabelWithHint: true,
            border: const OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 12),
        Row(
          mainAxisAlignment: MainAxisAlignment.end,
          children: <Widget>[
            TextButton(
              onPressed: _saving ? null : () => setState(() => _editing = false),
              child: Text(l10n.commonCancel),
            ),
            const SizedBox(width: 8),
            FilledButton.icon(
              key: const Key('norms-save-preset-btn'),
              onPressed: _saving ? null : () => _savePreset(l10n),
              icon: const Icon(YggIcons.save, size: 15),
              label: Text(l10n.normsActionSave),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildPresetList(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    List<NormPresetModel> items,
  ) {
    if (items.isEmpty) {
      return Padding(
        padding: const EdgeInsets.all(16),
        child: Text(
          l10n.normsEmptyCategory,
          style: Theme.of(
            context,
          ).textTheme.bodySmall?.copyWith(color: tokens.inkTertiary),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (final preset in items) ...<Widget>[
          Container(
            key: Key('norms-item-${preset.source}-${preset.name}'),
            margin: const EdgeInsets.only(bottom: 8),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: _previewPreset?.name == preset.name &&
                      _previewPreset?.source == preset.source
                  ? tokens.accentPrimarySoft
                  : tokens.surface,
              borderRadius: BorderRadius.circular(YggRadii.md),
              border: Border.all(color: tokens.borderSubtle),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Expanded(
                      child: InkWell(
                        onTap: () => setState(() {
                          _previewPreset =
                              _previewPreset?.name == preset.name &&
                                  _previewPreset?.source == preset.source
                              ? null
                              : preset;
                        }),
                        child: Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: <Widget>[
                            Text(
                              preset.localizedTitle(
                                Localizations.localeOf(context),
                              ),
                              style: Theme.of(context).textTheme.titleSmall
                                  ?.copyWith(
                                    color: tokens.inkPrimary,
                                    fontWeight: FontWeight.w600,
                                  ),
                            ),
                            YggPill(
                              label: _scopeLabel(l10n, preset.source),
                              foreground: preset.isBuiltin
                                  ? tokens.inkSecondary
                                  : tokens.accentPrimary,
                              background: preset.isBuiltin
                                  ? tokens.surfaceSubtle
                                  : tokens.accentPrimarySoft,
                              compact: true,
                            ),
                          ],
                        ),
                      ),
                    ),
                    if (preset.readonly)
                      TextButton.icon(
                        key: Key('norms-copy-${preset.name}'),
                        onPressed: _saving
                            ? null
                            : () => _copyBuiltinDraft(preset),
                        icon: const Icon(YggIcons.copy, size: 14),
                        label: Text(l10n.normsActionCopyBuiltin),
                      )
                    else ...<Widget>[
                      TextButton.icon(
                        key: Key('norms-edit-${preset.source}-${preset.name}'),
                        onPressed: _saving
                            ? null
                            : () => _startEditPreset(preset),
                        icon: const Icon(YggIcons.edit, size: 14),
                        label: Text(l10n.normsActionEdit),
                      ),
                      YggChromeIconButton(
                        key: Key(
                          'norms-delete-${preset.source}-${preset.name}',
                        ),
                        icon: YggIcons.trash,
                        tooltip: l10n.normsActionDelete,
                        size: 28,
                        iconSize: 15,
                        iconColor: tokens.semanticError,
                        onPressed: _saving
                            ? null
                            : () => _deletePreset(l10n, preset),
                      ),
                    ],
                  ],
                ),
                if (preset.localizedSummary(
                  Localizations.localeOf(context),
                ).isNotEmpty) ...<Widget>[
                  const SizedBox(height: 4),
                  Text(
                    preset.localizedSummary(Localizations.localeOf(context)),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                  ),
                ],
                if (_previewPreset?.name == preset.name &&
                    _previewPreset?.source == preset.source) ...<Widget>[
                  const SizedBox(height: 8),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: tokens.surfaceSubtle,
                      borderRadius: BorderRadius.circular(YggRadii.sm),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        if (preset.readonly) ...<Widget>[
                          Text(
                            l10n.normsReadonlyHint,
                            style: Theme.of(context).textTheme.labelSmall
                                ?.copyWith(color: tokens.inkTertiary),
                          ),
                          const SizedBox(height: 4),
                        ],
                        SelectableText(
                          preset.localizedBody(Localizations.localeOf(context)),
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(
                                color: tokens.inkPrimary,
                                height: 1.55,
                              ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final overview = _overview;
    final items = overview?.forCategory(_category) ?? const <NormPresetModel>[];

    final content = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            if (widget.embedded) ...<Widget>[
              YggChromeIconButton(
                key: const Key('norms-subview-back-btn'),
                icon: YggIcons.chevronLeft,
                tooltip: l10n.commonBack,
                onPressed: () => widget.onClose?.call(),
              ),
              const SizedBox(width: 4),
            ],
            Icon(YggIcons.norms, size: 18, color: tokens.inkPrimary),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                l10n.normsManageTitle,
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            if (!_editing && overview != null) ...<Widget>[
              OutlinedButton.icon(
                key: const Key('norms-import-st-btn'),
                onPressed: _saving ? null : () => _openStPresetImport(l10n),
                icon: const Icon(YggIcons.importFile, size: 14),
                label: Text(l10n.normsImportStAction),
              ),
              const SizedBox(width: 6),
              OutlinedButton.icon(
                key: const Key('norms-new-preset-btn'),
                onPressed: _saving ? null : () => _startNewPreset(),
                icon: const Icon(YggIcons.plus, size: 14),
                label: Text(l10n.normsActionNew),
              ),
            ],
            const SizedBox(width: 4),
            YggChromeIconButton(
              key: const Key('norms-dialog-close-btn'),
              icon: YggIcons.close,
              tooltip: l10n.commonCancel,
              onPressed: () {
                if (widget.embedded) {
                  widget.onClose?.call();
                } else {
                  Navigator.of(context).pop(_overview);
                }
              },
            ),
          ],
        ),
        const SizedBox(height: 10),
        if (_loading)
          Padding(
            padding: const EdgeInsets.all(24),
            child: Center(
              child: CircularProgressIndicator(color: tokens.accentPrimary),
            ),
          )
        else if (overview != null) ...<Widget>[
          Align(
            alignment: Alignment.centerLeft,
            child: YggSegmentedControl<String>(
              key: const Key('norms-category-segmented'),
              value: _category,
              onChanged: (String next) {
                setState(() {
                  _category = next;
                  _editing = false;
                  _previewPreset = null;
                  _error = null;
                  _statusNotice = null;
                });
              },
              options: <YggSegmentedOption<String>>[
                for (final cat in kNormsCategories)
                  YggSegmentedOption<String>(
                    value: cat,
                    label: _categoryLabel(l10n, cat),
                    itemKey: Key('norms-cat-$cat'),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          if (_error != null) ...<Widget>[
            Container(
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: tokens.semanticError.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(YggRadii.sm),
              ),
              child: Text(
                _error!,
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: tokens.semanticError),
              ),
            ),
            const SizedBox(height: 8),
          ] else if (_statusNotice != null) ...<Widget>[
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: tokens.accentPrimarySoft,
                borderRadius: BorderRadius.circular(YggRadii.sm),
              ),
              child: Text(
                _statusNotice!,
                style: Theme.of(
                  context,
                ).textTheme.labelSmall?.copyWith(color: tokens.accentPrimary),
              ),
            ),
            const SizedBox(height: 8),
          ],
          Flexible(
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  if (!_editing) ...<Widget>[
                    _buildProjectDefaultsCard(context, l10n, tokens, overview),
                    const SizedBox(height: 12),
                    _buildPresetList(context, l10n, tokens, items),
                  ] else
                    _buildEditorForm(context, l10n, tokens, overview),
                ],
              ),
            ),
          ),
        ],
      ],
    );

    final pendingImport = _pendingImportFile;
    final Widget activeBody = pendingImport != null
        ? StPresetImportDialog(
            gateway: widget.gateway,
            appDataDir: widget.appDataDir,
            worldId: widget.worldId,
            localRoot: widget.localRoot,
            initialOverview: _overview,
            initialSettings: widget.initialSettings,
            initialPickedFile: pendingImport,
            pickStPresetFile: widget.pickStPresetFile,
            embedded: true,
            onClose: _closeEmbeddedImport,
            onSaved: (NormsOverviewModel imported) =>
                _handleEmbeddedImportSaved(l10n, imported),
          )
        : content;

    if (widget.embedded) {
      return KeyedSubtree(
        key: const Key('norms-preset-editor-dialog'),
        child: activeBody,
      );
    }

    if (widget.asDialog) {
      return Dialog(
        key: const Key('norms-preset-editor-dialog'),
        backgroundColor: tokens.canvas,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(YggRadii.lg),
          side: BorderSide(color: tokens.borderSubtle),
        ),
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxWidth: pendingImport != null ? 740 : 620,
            maxHeight: pendingImport != null ? 780 : 720,
          ),
          child: Padding(
            padding: const EdgeInsets.all(YggSpacing.lg),
            child: activeBody,
          ),
        ),
      );
    }

    return SafeArea(
      child: Container(
        key: const Key('norms-preset-editor-dialog'),
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.9,
        ),
        padding: EdgeInsets.fromLTRB(
          YggSpacing.md,
          YggSpacing.md,
          YggSpacing.md,
          YggSpacing.md + MediaQuery.viewInsetsOf(context).bottom,
        ),
        decoration: BoxDecoration(
          color: tokens.canvas,
          borderRadius: const BorderRadius.vertical(
            top: Radius.circular(YggRadii.lg),
          ),
          border: Border(top: BorderSide(color: tokens.borderSubtle)),
        ),
        child: activeBody,
      ),
    );
  }
}
