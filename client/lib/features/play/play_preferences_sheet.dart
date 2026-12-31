import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';

import '../../app.dart';
import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/norms_models.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../norms/norms_preset_editor_dialog.dart';
import '../norms/st_preset_import_dialog.dart';

enum _PlayPrefsSubView { form, managePresets, importSt }

const String _kStyleInheritToken = '__inherit__';
const String _kStyleOffToken = '__off__';
const String _kStyleCustomOnlyToken = '__custom_only__';

String _followTextNormsLabel(
  AppLocalizations l10n,
  NormsOverviewModel? overview,
  Locale locale,
) {
  if (overview == null) return l10n.normsBindingFollow;
  final raw = overview.config.textNorms;
  final current = raw == kNormsOff
      ? l10n.normsBindingOff
      : (raw == kNormsBuiltin
            ? l10n.normsBindingBuiltin
            : localizedPresetLabel(overview, kNormsCategoryText, raw, locale));
  return l10n.normsBindingFollowWithCurrent(current);
}

String _followStylePresetLabel(
  AppLocalizations l10n,
  NormsOverviewModel? overview,
  Locale locale,
) {
  if (overview == null) return l10n.normsBindingFollow;
  final raw = overview.config.stylePreset;
  final current = raw == kNormsStyleUnset
      ? l10n.normsBindingUnset
      : localizedPresetLabel(overview, kNormsCategoryStyle, raw, locale);
  return l10n.normsBindingFollowWithCurrent(current);
}

/// 扮演偏好面板（聚焦当前作品/存档特例：文本规范、文风/人称/篇幅、旁白角色）。
class PlayPreferencesSheet extends StatefulWidget {
  const PlayPreferencesSheet({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.worldId,
    required this.initialSession,
    required this.onSessionUpdated,
    this.onOpenGlobalSettings,
    this.asDialog = true,
    this.pickStPresetFile,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final String worldId;
  final WorldSessionBundle initialSession;
  final ValueChanged<WorldSessionBundle> onSessionUpdated;
  final VoidCallback? onOpenGlobalSettings;
  final bool asDialog;
  @visibleForTesting
  final Future<StPresetPickedFile?> Function()? pickStPresetFile;

  @override
  State<PlayPreferencesSheet> createState() => _PlayPreferencesSheetState();
}

class _PlayPreferencesSheetState extends State<PlayPreferencesSheet> {
  late String _textNorms;
  late String _styleSelection;
  late bool _narratorEnabled;
  late String _narratorPreset;
  NormsOverviewModel? _overview;
  bool _saving = false;
  String? _error;
  _PlayPrefsSubView _subView = _PlayPrefsSubView.form;
  String _manageCategory = kNormsCategoryText;
  bool _manageShowsImport = false;
  StPresetPickedFile? _pendingImportFile;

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
    final prefs = widget.initialSession.preferences;
    _textNorms = prefs.textNorms;
    _styleSelection = _mapInitialStyleSelection(prefs.style);
    _narratorEnabled = prefs.narratorPersona.enabled;
    _narratorPreset = prefs.narratorPersona.preset;
    _customNormsCtrl = TextEditingController(text: prefs.textNormsCustom);
    _styleCustomCtrl = TextEditingController(text: prefs.style.custom);
    _stylePovCtrl = TextEditingController(text: prefs.style.pov);
    _styleLengthCtrl = TextEditingController(text: prefs.style.length);
    _narratorNameCtrl = TextEditingController(text: prefs.narratorPersona.name);
    _narratorRoleCtrl = TextEditingController(text: prefs.narratorPersona.role);
    _narratorTraitsCtrl = TextEditingController(
      text: prefs.narratorPersona.traits,
    );
    _narratorVoiceCtrl = TextEditingController(
      text: prefs.narratorPersona.voice,
    );
    _loadOverview();
  }

  static String _mapInitialStyleSelection(PlayStylePrefsModel style) {
    if (style.mode == 'off') return _kStyleOffToken;
    if (style.mode == 'inherit') return _kStyleInheritToken;
    if (style.preset.isNotEmpty) return style.preset;
    return _kStyleCustomOnlyToken;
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
      // 保留既有值，不阻断编辑。
    }
  }

  void _openPresetManager(String initialCategory) {
    setState(() {
      _manageCategory = initialCategory;
      _manageShowsImport = false;
      _subView = _PlayPrefsSubView.managePresets;
    });
  }

  Future<void> _startImportStPreset(AppLocalizations l10n) async {
    final picked = await pickStPresetJsonFile(
      overridePicker: widget.pickStPresetFile,
      dialogTitle: l10n.normsImportStAction,
    );
    if (!mounted || picked == null) return;
    setState(() {
      _pendingImportFile = picked;
      _subView = _PlayPrefsSubView.importSt;
    });
  }

  void _returnToForm({NormsOverviewModel? imported}) {
    if (!mounted) return;
    setState(() {
      if (imported != null) _overview = imported;
      _manageShowsImport = false;
      _pendingImportFile = null;
      _subView = _PlayPrefsSubView.form;
    });
    unawaited(_loadOverview());
  }

  Map<String, dynamic> _buildStylePatch() {
    if (_styleSelection == _kStyleOffToken) {
      return <String, dynamic>{
        'mode': 'off',
        'preset': '',
        'custom': '',
        'pov': '',
        'length': '',
      };
    }
    final custom = _styleCustomCtrl.text.trim();
    final pov = _stylePovCtrl.text.trim();
    final length = _styleLengthCtrl.text.trim();
    if (_styleSelection == _kStyleInheritToken) {
      if (custom.isEmpty && pov.isEmpty && length.isEmpty) {
        return <String, dynamic>{
          'mode': 'inherit',
          'preset': '',
          'custom': '',
          'pov': '',
          'length': '',
        };
      }
      final projectDefault = _overview?.config.stylePreset ?? kNormsStyleUnset;
      return <String, dynamic>{
        'mode': 'custom',
        'preset': projectDefault == kNormsStyleUnset ? '' : projectDefault,
        'custom': custom,
        'pov': pov,
        'length': length,
      };
    }
    return <String, dynamic>{
      'mode': 'custom',
      'preset': _styleSelection == _kStyleCustomOnlyToken
          ? ''
          : _styleSelection,
      'custom': custom,
      'pov': pov,
      'length': length,
    };
  }

  Future<void> _confirmAndSave() async {
    final l10n = AppLocalizations.of(context)!;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final patch = <String, dynamic>{
        'textNorms': _textNorms,
        'textNormsCustom': _customNormsCtrl.text.trim(),
        'style': _buildStylePatch(),
        'narratorPersona': <String, dynamic>{
          'enabled': _narratorEnabled,
          'preset': _narratorPreset,
          'name': _narratorNameCtrl.text.trim(),
          'role': _narratorRoleCtrl.text.trim(),
          'traits': _narratorTraitsCtrl.text.trim(),
          'voice': _narratorVoiceCtrl.text.trim(),
        },
      };
      final raw = await widget.gateway.storageUpdateSavePreferences(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        patchJson: jsonEncode(patch),
      );
      if (!mounted) return;
      final bundle = WorldSessionBundle.parse(raw);
      widget.onSessionUpdated(bundle);
      Navigator.of(context).pop();
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = l10n.playPrefsSaveFailed(err.toString());
      });
    }
  }

  Widget _sectionHeader(
    BuildContext context,
    YggThemeTokens tokens,
    String title, {
    Widget? trailing,
  }) {
    final titleWidget = Text(
      title,
      style: Theme.of(context).textTheme.labelLarge?.copyWith(
        color: tokens.inkPrimary,
        fontWeight: FontWeight.w600,
      ),
    );
    if (trailing == null) {
      return titleWidget;
    }
    return Wrap(
      alignment: WrapAlignment.spaceBetween,
      crossAxisAlignment: WrapCrossAlignment.center,
      spacing: 8,
      runSpacing: 4,
      children: <Widget>[titleWidget, trailing],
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
    final currentTextNorms = _textNorms;
    final textNormsMissing =
        overview != null &&
        !textOptions.contains(currentTextNorms) &&
        !const <String>{'inherit', 'off', 'builtin'}.contains(currentTextNorms);
    if (!textOptions.contains(currentTextNorms)) {
      textOptions.add(currentTextNorms);
    }

    final styleOptions = <String>[
      _kStyleInheritToken,
      _kStyleOffToken,
      _kStyleCustomOnlyToken,
      for (final p in overview?.stylePresets ?? const <NormPresetModel>[])
        p.name,
    ];
    final curStyleSelection = _styleSelection;
    final isReservedStyle = const <String>{
      _kStyleInheritToken,
      _kStyleOffToken,
      _kStyleCustomOnlyToken,
    }.contains(curStyleSelection);
    final stylePresetMissing =
        overview != null &&
        !isReservedStyle &&
        !styleOptions.contains(curStyleSelection);
    if (!styleOptions.contains(curStyleSelection)) {
      styleOptions.add(curStyleSelection);
    }

    final narratorPresets = <String>[
      '',
      for (final p in overview?.narratorPresets ?? const <NormPresetModel>[])
        p.name,
    ];
    final curNarratorPreset = _narratorPreset;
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
                  trailing: Wrap(
                    spacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: <Widget>[
                      TextButton.icon(
                        key: const Key('play-prefs-import-st-btn'),
                        onPressed: _saving
                            ? null
                            : () => _startImportStPreset(l10n),
                        icon: const Icon(YggIcons.importFile, size: 14),
                        label: Text(l10n.normsImportStAction),
                      ),
                      TextButton.icon(
                        key: const Key('play-prefs-manage-presets-btn'),
                        onPressed: _saving
                            ? null
                            : () => _openPresetManager(kNormsCategoryText),
                        icon: const Icon(YggIcons.norms, size: 14),
                        label: Text(l10n.normsManageAction),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 6),
                KeyedSubtree(
                  key: ValueKey<String>('play-prefs-text-$currentTextNorms'),
                  child: DropdownButtonFormField<String>(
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
                                      ? _followTextNormsLabel(
                                          l10n,
                                          overview,
                                          Localizations.localeOf(context),
                                        )
                                      : (val == 'off'
                                            ? l10n.normsBindingOff
                                            : (val == 'builtin'
                                                  ? l10n.normsBindingBuiltin
                                                  : localizedPresetLabel(
                                                      overview,
                                                      kNormsCategoryText,
                                                      val,
                                                      Localizations.localeOf(
                                                        context,
                                                      ),
                                                    ))),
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
                              setState(() => _textNorms = next);
                            }
                          },
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  key: const Key('play-prefs-custom-norms-field'),
                  controller: _customNormsCtrl,
                  minLines: 1,
                  maxLines: 3,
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
                KeyedSubtree(
                  key: ValueKey<String>('play-prefs-style-$curStyleSelection'),
                  child: DropdownButtonFormField<String>(
                    key: const Key('play-prefs-style-preset-dropdown'),
                    initialValue: curStyleSelection,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: l10n.playPrefsStylePresetLabel,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                    items: <DropdownMenuItem<String>>[
                      for (final val in styleOptions)
                        DropdownMenuItem<String>(
                          value: val,
                          child: Row(
                            children: <Widget>[
                              Expanded(
                                child: Text(
                                  val == _kStyleInheritToken
                                      ? _followStylePresetLabel(
                                          l10n,
                                          overview,
                                          Localizations.localeOf(context),
                                        )
                                      : (val == _kStyleOffToken
                                            ? l10n.playPrefsStyleModeOff
                                            : (val == _kStyleCustomOnlyToken
                                                  ? l10n
                                                        .playPrefsStyleCustomOnly
                                                  : localizedPresetLabel(
                                                      overview,
                                                      kNormsCategoryStyle,
                                                      val,
                                                      Localizations.localeOf(
                                                        context,
                                                      ),
                                                    ))),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              if (val == curStyleSelection &&
                                  stylePresetMissing)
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
                              setState(() => _styleSelection = next);
                            }
                          },
                  ),
                ),
                if (curStyleSelection != _kStyleOffToken) ...<Widget>[
                  const SizedBox(height: 8),
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: TextField(
                          key: const Key('play-prefs-style-pov-field'),
                          controller: _stylePovCtrl,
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
                  value: _narratorEnabled,
                  onChanged: _saving
                      ? null
                      : (bool next) => setState(() => _narratorEnabled = next),
                ),
                if (_narratorEnabled) ...<Widget>[
                  KeyedSubtree(
                    key: ValueKey<String>(
                      'play-prefs-narrator-$curNarratorPreset',
                    ),
                    child: DropdownButtonFormField<String>(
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
                              val.isEmpty
                                  ? l10n.playPrefsNarratorNone
                                  : localizedPresetLabel(
                                      overview,
                                      kNormsCategoryNarrator,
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
                                setState(() => _narratorPreset = next);
                              }
                            },
                    ),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: TextField(
                          key: const Key('play-prefs-narrator-name'),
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
                          key: const Key('play-prefs-narrator-role'),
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
                          key: const Key('play-prefs-narrator-traits'),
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
                          key: const Key('play-prefs-narrator-voice'),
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
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Row(
          children: <Widget>[
            if (widget.onOpenGlobalSettings != null)
              TextButton.icon(
                key: const Key('play-prefs-open-global-settings-btn'),
                onPressed: _saving
                    ? null
                    : () {
                        final cb = widget.onOpenGlobalSettings!;
                        Navigator.of(context).pop();
                        cb();
                      },
                icon: const Icon(YggIcons.settings, size: 15),
                label: Text(l10n.playPrefsOpenGlobalSettings),
              ),
            const Spacer(),
            TextButton(
              key: const Key('play-prefs-cancel-btn'),
              onPressed: _saving ? null : () => Navigator.of(context).pop(),
              child: Text(l10n.commonCancel),
            ),
            const SizedBox(width: 8),
            FilledButton.icon(
              key: const Key('play-prefs-save-btn'),
              onPressed: _saving ? null : _confirmAndSave,
              icon: const Icon(YggIcons.check, size: 15),
              label: Text(l10n.commonConfirm),
            ),
          ],
        ),
      ],
    );

    final initialSettings = YggSettingsScope.maybeOf(context);
    final Widget activeChild;
    final double maxWidth;
    final double maxHeight;
    switch (_subView) {
      case _PlayPrefsSubView.form:
        activeChild = body;
        maxWidth = 520;
        maxHeight = 720;
      case _PlayPrefsSubView.managePresets:
        activeChild = NormsPresetEditorDialog(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          initialCategory: _manageCategory,
          initialOverview: _overview,
          initialSettings: initialSettings,
          pickStPresetFile: widget.pickStPresetFile,
          embedded: true,
          onImportViewChanged: (bool importing) {
            if (!mounted || _manageShowsImport == importing) return;
            setState(() => _manageShowsImport = importing);
          },
          onOverviewChanged: (NormsOverviewModel next) {
            if (mounted) setState(() => _overview = next);
          },
          onClose: _returnToForm,
        );
        maxWidth = _manageShowsImport ? 740 : 620;
        maxHeight = _manageShowsImport ? 780 : 720;
      case _PlayPrefsSubView.importSt:
        activeChild = StPresetImportDialog(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          initialOverview: _overview,
          initialSettings: initialSettings,
          initialPickedFile: _pendingImportFile,
          pickStPresetFile: widget.pickStPresetFile,
          embedded: true,
          onClose: _returnToForm,
          onSaved: (NormsOverviewModel imported) =>
              _returnToForm(imported: imported),
        );
        maxWidth = 740;
        maxHeight = 780;
    }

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
          constraints: BoxConstraints(maxWidth: maxWidth, maxHeight: maxHeight),
          child: Padding(
            padding: const EdgeInsets.all(YggSpacing.lg),
            child: activeChild,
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
        child: activeChild,
      ),
    );
  }
}
