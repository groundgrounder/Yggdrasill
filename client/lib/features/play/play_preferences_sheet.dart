import 'dart:convert';

import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/norms_models.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../norms/norms_preset_editor_dialog.dart';

/// 扮演顶栏单一偏好面板（收拢 5 类开关：文本规范、文风/人称/篇幅、旁白角色、动态设定、行动选项）。
class PlayPreferencesSheet extends StatefulWidget {
  const PlayPreferencesSheet({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.worldId,
    required this.initialSession,
    required this.onSessionUpdated,
    this.asDialog = true,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final String worldId;
  final WorldSessionBundle initialSession;
  final ValueChanged<WorldSessionBundle> onSessionUpdated;
  final bool asDialog;

  @override
  State<PlayPreferencesSheet> createState() => _PlayPreferencesSheetState();
}

class _PlayPreferencesSheetState extends State<PlayPreferencesSheet> {
  late PlayPreferencesModel _prefs;
  late bool _living;
  NormsOverviewModel? _overview;
  bool _saving = false;
  String? _error;

  late final TextEditingController _customNormsCtrl;
  late final TextEditingController _styleCustomCtrl;
  late final TextEditingController _stylePovCtrl;
  late final TextEditingController _styleLengthCtrl;
  late final TextEditingController _narratorNameCtrl;
  late final TextEditingController _narratorRoleCtrl;
  late final TextEditingController _narratorTraitsCtrl;
  late final TextEditingController _narratorVoiceCtrl;

  @override
  void initState() {
    super.initState();
    _prefs = widget.initialSession.preferences;
    _living = widget.initialSession.living;
    _customNormsCtrl = TextEditingController(text: _prefs.textNormsCustom);
    _styleCustomCtrl = TextEditingController(text: _prefs.style.custom);
    _stylePovCtrl = TextEditingController(text: _prefs.style.pov);
    _styleLengthCtrl = TextEditingController(text: _prefs.style.length);
    _narratorNameCtrl = TextEditingController(text: _prefs.narratorPersona.name);
    _narratorRoleCtrl = TextEditingController(text: _prefs.narratorPersona.role);
    _narratorTraitsCtrl = TextEditingController(
      text: _prefs.narratorPersona.traits,
    );
    _narratorVoiceCtrl = TextEditingController(
      text: _prefs.narratorPersona.voice,
    );
    _loadOverview();
  }

  @override
  void dispose() {
    _customNormsCtrl.dispose();
    _styleCustomCtrl.dispose();
    _stylePovCtrl.dispose();
    _styleLengthCtrl.dispose();
    _narratorNameCtrl.dispose();
    _narratorRoleCtrl.dispose();
    _narratorTraitsCtrl.dispose();
    _narratorVoiceCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadOverview() async {
    try {
      final raw = await widget.gateway.normsLoadOverview(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      if (!mounted) return;
      setState(() => _overview = NormsOverviewModel.parse(raw));
    } catch (_) {
      // 保留既有值，不阻断开关操作。
    }
  }

  Future<void> _commitPatch({
    Map<String, dynamic>? patch,
    bool? living,
  }) async {
    final l10n = AppLocalizations.of(context)!;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final raw = await widget.gateway.storageUpdateSavePreferences(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        patchJson: jsonEncode(patch ?? const <String, dynamic>{}),
        living: living,
      );
      if (!mounted) return;
      final bundle = WorldSessionBundle.parse(raw);
      setState(() {
        _prefs = bundle.preferences;
        _living = bundle.living;
        _saving = false;
      });
      widget.onSessionUpdated(bundle);
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = l10n.playPrefsSaveFailed(err.toString());
      });
    }
  }

  Future<void> _openPresetManager(String initialCategory) async {
    if (widget.asDialog) {
      await showDialog<NormsOverviewModel?>(
        context: context,
        builder: (_) => NormsPresetEditorDialog(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          initialCategory: initialCategory,
          initialOverview: _overview,
          onOverviewChanged: (NormsOverviewModel next) {
            if (mounted) setState(() => _overview = next);
          },
          asDialog: true,
        ),
      );
    } else {
      await showModalBottomSheet<NormsOverviewModel?>(
        context: context,
        isScrollControlled: true,
        backgroundColor: Colors.transparent,
        builder: (_) => NormsPresetEditorDialog(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          initialCategory: initialCategory,
          initialOverview: _overview,
          onOverviewChanged: (NormsOverviewModel next) {
            if (mounted) setState(() => _overview = next);
          },
          asDialog: false,
        ),
      );
    }
  }

  Future<void> _saveTextFields() async {
    await _commitPatch(
      patch: <String, dynamic>{
        'textNormsCustom': _customNormsCtrl.text.trim(),
        'style': <String, dynamic>{
          'custom': _styleCustomCtrl.text.trim(),
          'pov': _stylePovCtrl.text.trim(),
          'length': _styleLengthCtrl.text.trim(),
        },
        'narratorPersona': <String, dynamic>{
          'enabled': _prefs.narratorPersona.enabled,
          'preset': _prefs.narratorPersona.preset,
          'name': _narratorNameCtrl.text.trim(),
          'role': _narratorRoleCtrl.text.trim(),
          'traits': _narratorTraitsCtrl.text.trim(),
          'voice': _narratorVoiceCtrl.text.trim(),
        },
      },
      living: _living,
    );
  }

  Widget _sectionHeader(
    BuildContext context,
    YggThemeTokens tokens,
    String title, {
    Widget? trailing,
  }) {
    return Row(
      children: <Widget>[
        Expanded(
          child: Text(
            title,
            style: Theme.of(context).textTheme.labelLarge?.copyWith(
              color: tokens.inkPrimary,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
        ?trailing,
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final overview = _overview;

    final textOptions = <String>[
      'inherit',
      'off',
      'builtin',
      for (final p in overview?.textNormsPresets ?? const <NormPresetModel>[])
        if (!p.isBuiltin) p.name,
    ];
    final currentTextNorms = _prefs.textNorms;
    final textNormsMissing =
        overview != null &&
        !textOptions.contains(currentTextNorms) &&
        !const <String>{'inherit', 'off', 'builtin'}.contains(currentTextNorms);
    if (!textOptions.contains(currentTextNorms)) {
      textOptions.add(currentTextNorms);
    }

    final stylePresets = <String>[
      '',
      for (final p in overview?.stylePresets ?? const <NormPresetModel>[])
        p.name,
    ];
    final curStylePreset = _prefs.style.preset;
    final stylePresetMissing =
        overview != null &&
        curStylePreset.isNotEmpty &&
        !stylePresets.contains(curStylePreset);
    if (!stylePresets.contains(curStylePreset)) {
      stylePresets.add(curStylePreset);
    }

    final narratorPresets = <String>[
      '',
      for (final p in overview?.narratorPresets ?? const <NormPresetModel>[])
        p.name,
    ];
    final curNarratorPreset = _prefs.narratorPersona.preset;
    if (!narratorPresets.contains(curNarratorPreset)) {
      narratorPresets.add(curNarratorPreset);
    }

    final body = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Icon(YggIcons.playPrefs, size: 18, color: tokens.inkPrimary),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                l10n.playPrefsSheetTitle,
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            YggChromeIconButton(
              key: const Key('play-prefs-close-btn'),
              icon: YggIcons.close,
              tooltip: l10n.commonCancel,
              onPressed: () => Navigator.of(context).pop(),
            ),
          ],
        ),
        if (_error != null) ...<Widget>[
          const SizedBox(height: 8),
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
        ],
        const SizedBox(height: 8),
        Divider(height: 1, color: tokens.borderSubtle),
        const SizedBox(height: 10),
        Flexible(
          child: SingleChildScrollView(
            padding: const EdgeInsets.only(top: 6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                // 1. 文本规范
                _sectionHeader(
                  context,
                  tokens,
                  l10n.playPrefsSectionTextNorms,
                  trailing: TextButton.icon(
                    key: const Key('play-prefs-manage-presets-btn'),
                    onPressed: () => _openPresetManager(kNormsCategoryText),
                    icon: const Icon(YggIcons.norms, size: 14),
                    label: Text(l10n.normsManageAction),
                  ),
                ),
                const SizedBox(height: 6),
                DropdownButtonFormField<String>(
                  key: const Key('play-prefs-text-norms-dropdown'),
                  initialValue: currentTextNorms,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                  items: <DropdownMenuItem<String>>[
                    for (final val in textOptions)
                      DropdownMenuItem<String>(
                        value: val,
                        child: Row(
                          children: <Widget>[
                            Expanded(
                              child: Text(
                                val == 'inherit'
                                    ? l10n.normsBindingFollow
                                    : (val == 'off'
                                          ? l10n.normsBindingOff
                                          : (val == 'builtin'
                                                ? l10n.normsBindingBuiltin
                                                : val)),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                            if (val == currentTextNorms && textNormsMissing)
                              YggPill(
                                label: l10n.normsMissingPresetBadge,
                                foreground: tokens.semanticWarning,
                                background: tokens.semanticWarningSoft,
                                compact: true,
                              ),
                          ],
                        ),
                      ),
                  ],
                  onChanged: _saving
                      ? null
                      : (String? next) {
                          if (next != null) {
                            _commitPatch(
                              patch: <String, dynamic>{'textNorms': next},
                            );
                          }
                        },
                ),
                const SizedBox(height: 8),
                TextField(
                  key: const Key('play-prefs-custom-norms-field'),
                  controller: _customNormsCtrl,
                  minLines: 1,
                  maxLines: 3,
                  onEditingComplete: _saveTextFields,
                  decoration: InputDecoration(
                    labelText: l10n.playPrefsCustomNormsLabel,
                    hintText: l10n.playPrefsCustomNormsHint,
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
                const SizedBox(height: 16),

                // 2. 文风、人称与单轮篇幅
                _sectionHeader(
                  context,
                  tokens,
                  l10n.playPrefsSectionStyle,
                  trailing: Icon(
                    YggIcons.stylePreset,
                    size: 14,
                    color: tokens.inkTertiary,
                  ),
                ),
                const SizedBox(height: 6),
                Align(
                  alignment: Alignment.centerLeft,
                  child: YggSegmentedControl<String>(
                    key: const Key('play-prefs-style-mode-segmented'),
                    value: _prefs.style.mode,
                    onChanged: (String next) {
                      if (_saving) return;
                      _commitPatch(
                        patch: <String, dynamic>{
                          'style': <String, dynamic>{'mode': next},
                        },
                      );
                    },
                    options: <YggSegmentedOption<String>>[
                      YggSegmentedOption<String>(
                        value: 'inherit',
                        label: l10n.playPrefsStyleModeInherit,
                        itemKey: const Key('play-prefs-style-inherit'),
                      ),
                      YggSegmentedOption<String>(
                        value: 'off',
                        label: l10n.playPrefsStyleModeOff,
                        itemKey: const Key('play-prefs-style-off'),
                      ),
                      YggSegmentedOption<String>(
                        value: 'custom',
                        label: l10n.playPrefsStyleModeCustom,
                        itemKey: const Key('play-prefs-style-custom'),
                      ),
                    ],
                  ),
                ),
                if (_prefs.style.mode == 'custom') ...<Widget>[
                  const SizedBox(height: 8),
                  DropdownButtonFormField<String>(
                    key: const Key('play-prefs-style-preset-dropdown'),
                    initialValue: curStylePreset,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: l10n.playPrefsStylePresetLabel,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                    items: <DropdownMenuItem<String>>[
                      for (final val in stylePresets)
                        DropdownMenuItem<String>(
                          value: val,
                          child: Row(
                            children: <Widget>[
                              Expanded(
                                child: Text(
                                  val.isEmpty ? l10n.normsBindingUnset : val,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              if (val == curStylePreset && stylePresetMissing)
                                YggPill(
                                  label: l10n.normsMissingPresetBadge,
                                  foreground: tokens.semanticWarning,
                                  background: tokens.semanticWarningSoft,
                                  compact: true,
                                ),
                            ],
                          ),
                        ),
                    ],
                    onChanged: _saving
                        ? null
                        : (String? next) {
                            if (next != null) {
                              _commitPatch(
                                patch: <String, dynamic>{
                                  'style': <String, dynamic>{
                                    'mode': 'custom',
                                    'preset': next,
                                  },
                                },
                              );
                            }
                          },
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: TextField(
                          key: const Key('play-prefs-style-pov-field'),
                          controller: _stylePovCtrl,
                          onEditingComplete: _saveTextFields,
                          decoration: InputDecoration(
                            labelText: l10n.playPrefsStylePovLabel,
                            hintText: l10n.playPrefsStylePovHint,
                            border: const OutlineInputBorder(),
                            isDense: true,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextField(
                          key: const Key('play-prefs-style-length-field'),
                          controller: _styleLengthCtrl,
                          onEditingComplete: _saveTextFields,
                          decoration: InputDecoration(
                            labelText: l10n.playPrefsStyleLengthLabel,
                            hintText: l10n.playPrefsStyleLengthHint,
                            border: const OutlineInputBorder(),
                            isDense: true,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    key: const Key('play-prefs-style-custom-field'),
                    controller: _styleCustomCtrl,
                    minLines: 1,
                    maxLines: 2,
                    onEditingComplete: _saveTextFields,
                    decoration: InputDecoration(
                      labelText: l10n.playPrefsStyleCustomLabel,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                ],
                const SizedBox(height: 16),

                // 3. 旁白角色
                _sectionHeader(context, tokens, l10n.playPrefsSectionNarrator),
                SwitchListTile(
                  key: const Key('play-prefs-narrator-switch'),
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: Text(l10n.playPrefsNarratorEnable),
                  value: _prefs.narratorPersona.enabled,
                  onChanged: _saving
                      ? null
                      : (bool next) => _commitPatch(
                          patch: <String, dynamic>{
                            'narratorPersona': <String, dynamic>{
                              'enabled': next,
                            },
                          },
                        ),
                ),
                if (_prefs.narratorPersona.enabled) ...<Widget>[
                  DropdownButtonFormField<String>(
                    key: const Key('play-prefs-narrator-preset-dropdown'),
                    initialValue: curNarratorPreset,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: l10n.playPrefsNarratorPresetLabel,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                    items: <DropdownMenuItem<String>>[
                      for (final val in narratorPresets)
                        DropdownMenuItem<String>(
                          value: val,
                          child: Text(
                            val.isEmpty ? l10n.playPrefsNarratorNone : val,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                    ],
                    onChanged: _saving
                        ? null
                        : (String? next) {
                            if (next != null) {
                              _commitPatch(
                                patch: <String, dynamic>{
                                  'narratorPersona': <String, dynamic>{
                                    'enabled': true,
                                    'preset': next,
                                  },
                                },
                              );
                            }
                          },
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: TextField(
                          key: const Key('play-prefs-narrator-name'),
                          controller: _narratorNameCtrl,
                          onEditingComplete: _saveTextFields,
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
                          key: const Key('play-prefs-narrator-role'),
                          controller: _narratorRoleCtrl,
                          onEditingComplete: _saveTextFields,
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
                          key: const Key('play-prefs-narrator-traits'),
                          controller: _narratorTraitsCtrl,
                          onEditingComplete: _saveTextFields,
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
                          key: const Key('play-prefs-narrator-voice'),
                          controller: _narratorVoiceCtrl,
                          onEditingComplete: _saveTextFields,
                          decoration: InputDecoration(
                            labelText: l10n.normsFieldNarratorVoice,
                            border: const OutlineInputBorder(),
                            isDense: true,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 12),

                // 4. 动态设定 (living)
                _sectionHeader(context, tokens, l10n.playPrefsSectionLiving),
                SwitchListTile(
                  key: const Key('play-prefs-living-switch'),
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: Text(l10n.playPrefsLivingTitle),
                  subtitle: Text(
                    l10n.playPrefsLivingDesc,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                  ),
                  value: _living,
                  onChanged: _saving ? null : (bool next) => _commitPatch(living: next),
                ),
                const SizedBox(height: 8),

                // 5. 结尾行动选项 (turnOptions)
                _sectionHeader(
                  context,
                  tokens,
                  l10n.playPrefsSectionTurnOptions,
                ),
                SwitchListTile(
                  key: const Key('play-prefs-turn-options-switch'),
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: Text(l10n.playPrefsTurnOptionsTitle),
                  subtitle: Text(
                    l10n.playPrefsTurnOptionsDesc,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                  ),
                  value: _prefs.turnOptions,
                  onChanged: _saving
                      ? null
                      : (bool next) => _commitPatch(
                          patch: <String, dynamic>{'turnOptions': next},
                        ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Row(
          mainAxisAlignment: MainAxisAlignment.end,
          children: <Widget>[
            FilledButton.icon(
              key: const Key('play-prefs-save-btn'),
              onPressed: _saving ? null : _saveTextFields,
              icon: const Icon(YggIcons.save, size: 15),
              label: Text(l10n.commonSave),
            ),
          ],
        ),
      ],
    );

    if (widget.asDialog) {
      return Dialog(
        key: const Key('play-prefs-sheet'),
        backgroundColor: tokens.canvas,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(YggRadii.lg),
          side: BorderSide(color: tokens.borderSubtle),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 520, maxHeight: 720),
          child: Padding(
            padding: const EdgeInsets.all(YggSpacing.lg),
            child: body,
          ),
        ),
      );
    }

    return SafeArea(
      child: Container(
        key: const Key('play-prefs-sheet'),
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
        child: body,
      ),
    );
  }
}
