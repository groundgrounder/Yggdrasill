import 'dart:convert';

import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/norms_models.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

enum RoleplayOpeningMode { roleplay, custom }

enum RoleplayGreetingMode { preset, ai, custom }

/// 扮演开局选择结果（直接对接 Rust `storage_create_save_with_opening`）。
@immutable
class RoleplayOpeningResult {
  const RoleplayOpeningResult({
    required this.playerMode,
    this.planId,
    this.roleId,
    this.customName = '',
    this.customBio = '',
    this.customAppearance = '',
    this.saveName = '',
    this.replaceActiveIfUnused = false,
    this.living = true,
    this.preferences,
    this.openingMode = 'preset',
    this.openingGreeting = '',
    this.openingHint = '',
  });

  final String playerMode; // 'roleplay' | 'custom'
  final String? planId;
  final String? roleId;
  final String customName;
  final String customBio;
  final String customAppearance;
  final String saveName;
  final bool replaceActiveIfUnused;
  final bool living;
  final PlayPreferencesModel? preferences;
  final String openingMode; // 'preset' | 'ai' | 'custom'
  final String openingGreeting;
  final String openingHint;

  String toOpeningOptionsJson() {
    final map = <String, dynamic>{
      'playerMode': playerMode,
      'replaceActiveIfUnused': replaceActiveIfUnused,
      'living': living,
      'openingMode': openingMode,
    };
    if (openingMode == 'custom' && openingGreeting.trim().isNotEmpty) {
      map['openingGreeting'] = openingGreeting.trim();
    }
    if (openingMode == 'ai' && openingHint.trim().isNotEmpty) {
      map['openingHint'] = openingHint.trim();
    }
    if (preferences != null) {
      map['preferences'] = preferences!.toJson();
    }
    if (planId != null && planId!.trim().isNotEmpty) {
      map['planId'] = planId!.trim();
    }
    if (playerMode == 'roleplay') {
      if (roleId != null && roleId!.trim().isNotEmpty) {
        map['roleId'] = roleId!.trim();
      }
    } else {
      final profile = <String, dynamic>{};
      if (customName.trim().isNotEmpty) profile['name'] = customName.trim();
      if (customBio.trim().isNotEmpty) profile['bio'] = customBio.trim();
      if (customAppearance.trim().isNotEmpty) {
        profile['appearance'] = customAppearance.trim();
      }
      map['customProfile'] = profile;
    }
    return jsonEncode(map);
  }
}

/// 跨端共享「扮演开局」弹窗（桌面居中 Dialog + 移动自适应工作表）：
/// - 多开局方案世界自动呈现方案选择器，单方案或无方案自动略过；
/// - 支持「扮演角色」（从世界书角色列表检索并挑选）与「新建角色」（姓名、身份简介与外貌）；
/// - 底部实时展示开局预览并触发「开始扮演」。
class RoleplayOpeningDialog extends StatefulWidget {
  const RoleplayOpeningDialog({
    super.key,
    required this.openingPlans,
    required this.characters,
    this.initialPlanId,
    this.defaultRoleId,
    this.defaultGreeting = '',
    this.initialIdentity,
    this.initialPreferences,
    this.initialLiving = true,
    this.normsOverview,
    this.showSaveNameField = true,
    this.replaceActiveIfUnused = false,
    this.asDialog = true,
  });

  final List<OpeningPlanItem> openingPlans;
  final List<WorldCharacterGroup> characters;
  final String? initialPlanId;
  final String? defaultRoleId;
  final String defaultGreeting;
  final PlayerIdentityModel? initialIdentity;
  final PlayPreferencesModel? initialPreferences;
  final bool initialLiving;
  final NormsOverviewModel? normsOverview;
  final bool showSaveNameField;
  final bool replaceActiveIfUnused;
  final bool asDialog;

  @override
  State<RoleplayOpeningDialog> createState() => _RoleplayOpeningDialogState();
}

class _RoleplayOpeningDialogState extends State<RoleplayOpeningDialog> {
  late RoleplayOpeningMode _mode;
  RoleplayGreetingMode _greetingMode = RoleplayGreetingMode.preset;
  String? _selectedPlanId;
  String? _selectedRoleId;
  String _searchQuery = '';
  String? _validationError;
  late String _openingTextNorms;
  late String _openingStylePreset;
  late bool _openingLiving;
  late bool _openingTurnOptions;
  bool _prefsDirty = false;

  final TextEditingController _searchCtrl = TextEditingController();
  final TextEditingController _nameCtrl = TextEditingController();
  final TextEditingController _bioCtrl = TextEditingController();
  final TextEditingController _appearanceCtrl = TextEditingController();
  final TextEditingController _greetingHintCtrl = TextEditingController();
  final TextEditingController _customGreetingCtrl = TextEditingController();
  final TextEditingController _saveNameCtrl = TextEditingController();

  WorldCharacterGroup? _findCharacter(String? roleId) {
    final trimmed = roleId?.trim();
    if (trimmed == null || trimmed.isEmpty) return null;
    return widget.characters.where((c) => c.id == trimmed).firstOrNull;
  }

  @override
  void initState() {
    super.initState();
    final plans = widget.openingPlans;
    if (plans.isNotEmpty) {
      final matched = widget.initialPlanId != null
          ? plans.where((p) => p.id == widget.initialPlanId).firstOrNull
          : null;
      final defaultPlan = plans.where((p) => p.isDefault).firstOrNull;
      _selectedPlanId = (matched ?? defaultPlan ?? plans.first).id;
    }

    final initId = widget.initialIdentity;
    final planRole = _findCharacter(_selectedPlan?.defaultRoleId);
    final faceRole = _findCharacter(widget.defaultRoleId);
    final initRole = (initId != null && initId.isRoleplay)
        ? _findCharacter(initId.roleId)
        : null;
    final customName = (initId != null && !initId.isRoleplay && initId.configured)
        ? initId.displayName.trim()
        : '';
    final sameNameRole = customName.isNotEmpty
        ? widget.characters
              .where((c) => c.id == customName || c.displayName == customName)
              .firstOrNull
        : null;
    final protagRole = widget.characters
        .where((c) => c.isProtagonistCategory)
        .firstOrNull;
    final firstRole = widget.characters.firstOrNull;
    final explicitRole = planRole ?? faceRole ?? sameNameRole;

    if (initId != null && !initId.isRoleplay && initId.configured) {
      if (explicitRole != null) {
        _mode = RoleplayOpeningMode.roleplay;
        _selectedRoleId = explicitRole.id;
      } else {
        _mode = RoleplayOpeningMode.custom;
        _nameCtrl.text = initId.displayName;
        _bioCtrl.text = initId.bio ?? '';
        _appearanceCtrl.text = initId.appearance ?? '';
        _selectedRoleId = (protagRole ?? firstRole)?.id;
      }
    } else if (widget.characters.isNotEmpty) {
      _mode = RoleplayOpeningMode.roleplay;
      _selectedRoleId =
          (planRole ?? faceRole ?? initRole ?? protagRole ?? firstRole)?.id;
    } else {
      _mode = RoleplayOpeningMode.custom;
    }

    final initPrefs = widget.initialPreferences ?? const PlayPreferencesModel();
    _openingTextNorms = initPrefs.textNorms;
    _openingStylePreset = initPrefs.style.mode == 'off'
        ? '__off__'
        : (initPrefs.style.mode == 'custom'
              ? (initPrefs.style.preset.isNotEmpty
                    ? initPrefs.style.preset
                    : '__custom_only__')
              : '');
    _openingLiving = widget.initialLiving;
    _openingTurnOptions = initPrefs.turnOptions;
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    _nameCtrl.dispose();
    _bioCtrl.dispose();
    _appearanceCtrl.dispose();
    _greetingHintCtrl.dispose();
    _customGreetingCtrl.dispose();
    _saveNameCtrl.dispose();
    super.dispose();
  }

  String get _effectivePresetGreeting {
    final plan = _selectedPlan;
    if (plan != null) {
      return plan.greeting.trim();
    }
    return widget.defaultGreeting.trim();
  }

  List<WorldCharacterGroup> get _filteredCharacters {
    final kw = _searchQuery.trim().toLowerCase();
    if (kw.isEmpty) return widget.characters;
    return widget.characters.where((c) {
      final hay = '${c.displayName} ${c.id} ${c.category} ${c.aliases.join(' ')} ${c.briefSummary}'
          .toLowerCase();
      return hay.contains(kw);
    }).toList();
  }

  OpeningPlanItem? get _selectedPlan {
    if (_selectedPlanId == null) return null;
    return widget.openingPlans
        .where((p) => p.id == _selectedPlanId)
        .firstOrNull;
  }

  WorldCharacterGroup? get _selectedCharacter {
    if (_selectedRoleId == null) return null;
    return widget.characters.where((c) => c.id == _selectedRoleId).firstOrNull;
  }

  String _followTextNormsLabel(AppLocalizations l10n, Locale locale) {
    final overview = widget.normsOverview;
    if (overview == null) return l10n.normsBindingFollow;
    final raw = overview.config.textNorms;
    final current = raw == kNormsOff
        ? l10n.normsBindingOff
        : (raw == kNormsBuiltin
              ? l10n.normsBindingBuiltin
              : localizedPresetLabel(overview, kNormsCategoryText, raw, locale));
    return l10n.normsBindingFollowWithCurrent(current);
  }

  String _followStylePresetLabel(AppLocalizations l10n, Locale locale) {
    final overview = widget.normsOverview;
    if (overview == null) return l10n.normsBindingFollow;
    final raw = overview.config.stylePreset;
    final current = raw == kNormsStyleUnset
        ? l10n.normsBindingUnset
        : localizedPresetLabel(overview, kNormsCategoryStyle, raw, locale);
    return l10n.normsBindingFollowWithCurrent(current);
  }

  PlayPreferencesModel? _buildOpeningPreferences() {
    if (!_prefsDirty) return widget.initialPreferences;
    final base = widget.initialPreferences ?? const PlayPreferencesModel();
    final PlayStylePrefsModel nextStyle;
    if (_openingStylePreset == '__off__') {
      nextStyle = const PlayStylePrefsModel(mode: 'off');
    } else if (_openingStylePreset.isEmpty) {
      nextStyle = const PlayStylePrefsModel(mode: 'inherit');
    } else if (_openingStylePreset == '__custom_only__') {
      nextStyle = base.style.copyWith(mode: 'custom', preset: '');
    } else {
      nextStyle = base.style.copyWith(
        mode: 'custom',
        preset: _openingStylePreset,
      );
    }
    return base.copyWith(
      textNorms: _openingTextNorms,
      turnOptions: _openingTurnOptions,
      style: nextStyle,
    );
  }

  void _submit(AppLocalizations l10n) {
    final prefs = _buildOpeningPreferences();
    if (_mode == RoleplayOpeningMode.roleplay &&
        (_selectedRoleId == null || _selectedRoleId!.trim().isEmpty)) {
      setState(() => _validationError = l10n.playOpeningRoleRequired);
      return;
    }
    final customGreeting = _customGreetingCtrl.text.trim();
    if (_greetingMode == RoleplayGreetingMode.custom &&
        customGreeting.isEmpty) {
      setState(() => _validationError = l10n.playOpeningGreetingCustomRequired);
      return;
    }
    final openingMode = _greetingMode.name;
    final openingGreeting = _greetingMode == RoleplayGreetingMode.custom
        ? customGreeting
        : '';
    final openingHint = _greetingMode == RoleplayGreetingMode.ai
        ? _greetingHintCtrl.text.trim()
        : '';

    if (_mode == RoleplayOpeningMode.roleplay) {
      Navigator.of(context).pop(
        RoleplayOpeningResult(
          playerMode: 'roleplay',
          planId: _selectedPlanId,
          roleId: _selectedRoleId,
          saveName: _saveNameCtrl.text.trim(),
          replaceActiveIfUnused: widget.replaceActiveIfUnused,
          living: _openingLiving,
          preferences: prefs,
          openingMode: openingMode,
          openingGreeting: openingGreeting,
          openingHint: openingHint,
        ),
      );
      return;
    }

    Navigator.of(context).pop(
      RoleplayOpeningResult(
        playerMode: 'custom',
        planId: _selectedPlanId,
        customName: _nameCtrl.text.trim(),
        customBio: _bioCtrl.text.trim(),
        customAppearance: _appearanceCtrl.text.trim(),
        saveName: _saveNameCtrl.text.trim(),
        replaceActiveIfUnused: widget.replaceActiveIfUnused,
        living: _openingLiving,
        preferences: prefs,
        openingMode: openingMode,
        openingGreeting: openingGreeting,
        openingHint: openingHint,
      ),
    );
  }

  String _previewIdentityLabel(AppLocalizations l10n) {
    if (_mode == RoleplayOpeningMode.roleplay) {
      final ch = _selectedCharacter;
      if (ch == null) return l10n.playOpeningRoleRequired;
      return l10n.playIdentityRoleplayTag(ch.displayName);
    }
    final name = _nameCtrl.text.trim();
    if (name.isEmpty) return l10n.playIdentityCustomUnnamed;
    return l10n.playIdentityCustomTag(name);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final showPlans = widget.openingPlans.length > 1;
    final plan = _selectedPlan;
    final filtered = _filteredCharacters;

    final body = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Icon(YggIcons.play, size: 18, color: tokens.inkPrimary),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                widget.replaceActiveIfUnused
                    ? l10n.playOpeningDialogTitle
                    : l10n.playSavesCreateAction,
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            YggChromeIconButton(
              key: const Key('roleplay-opening-close-btn'),
              icon: YggIcons.close,
              tooltip: l10n.commonCancel,
              onPressed: () => Navigator.of(context).pop(),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Flexible(
          child: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                if (showPlans) ...<Widget>[
                  Text(
                    l10n.playOpeningPlanSection,
                    style: Theme.of(context).textTheme.labelMedium?.copyWith(
                      color: tokens.inkSecondary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: <Widget>[
                      for (final item in widget.openingPlans)
                        _OpeningPlanCard(
                          plan: item,
                          selected: item.id == _selectedPlanId,
                          onTap: () => setState(() {
                            _selectedPlanId = item.id;
                            final planRole = _findCharacter(item.defaultRoleId);
                            if (planRole != null) {
                              _selectedRoleId = planRole.id;
                            }
                          }),
                        ),
                    ],
                  ),
                  const SizedBox(height: 14),
                ],
                Align(
                  alignment: Alignment.centerLeft,
                  child: YggSegmentedControl<RoleplayOpeningMode>(
                    key: const Key('roleplay-opening-mode-segmented'),
                    value: _mode,
                    onChanged: (RoleplayOpeningMode next) {
                      setState(() {
                        _mode = next;
                        _validationError = null;
                      });
                    },
                    options: <YggSegmentedOption<RoleplayOpeningMode>>[
                      YggSegmentedOption<RoleplayOpeningMode>(
                        value: RoleplayOpeningMode.roleplay,
                        label: l10n.playOpeningModeRoleplay,
                        itemKey: const Key('roleplay-opening-tab-roleplay'),
                      ),
                      YggSegmentedOption<RoleplayOpeningMode>(
                        value: RoleplayOpeningMode.custom,
                        label: l10n.playOpeningModeCustom,
                        itemKey: const Key('roleplay-opening-tab-custom'),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                if (_mode == RoleplayOpeningMode.roleplay) ...<Widget>[
                  if (widget.characters.isEmpty)
                    Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: tokens.surfaceSubtle,
                        borderRadius: BorderRadius.circular(YggRadii.md),
                      ),
                      child: Text(
                        l10n.playOpeningRoleEmpty,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: tokens.inkSecondary,
                        ),
                      ),
                    )
                  else ...<Widget>[
                    Container(
                      height: 34,
                      padding: const EdgeInsets.symmetric(horizontal: 10),
                      decoration: BoxDecoration(
                        color: tokens.surfaceSubtle,
                        borderRadius: BorderRadius.circular(YggRadii.sm),
                      ),
                      child: Row(
                        children: <Widget>[
                          Icon(
                            YggIcons.search,
                            size: 14,
                            color: tokens.inkTertiary,
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: TextField(
                              key: const Key('roleplay-opening-role-search'),
                              controller: _searchCtrl,
                              onChanged: (String v) =>
                                  setState(() => _searchQuery = v),
                              style: Theme.of(context).textTheme.bodySmall
                                  ?.copyWith(color: tokens.inkPrimary),
                              decoration: InputDecoration(
                                isDense: true,
                                border: InputBorder.none,
                                enabledBorder: InputBorder.none,
                                focusedBorder: InputBorder.none,
                                hintText: l10n.playOpeningRoleSearchHint,
                                hintStyle: Theme.of(context).textTheme.bodySmall
                                    ?.copyWith(color: tokens.inkTertiary),
                                contentPadding: EdgeInsets.zero,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 8),
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxHeight: 220),
                      child: Container(
                        key: const Key('roleplay-opening-role-list'),
                        decoration: BoxDecoration(
                          color: tokens.surface,
                          borderRadius: BorderRadius.circular(YggRadii.md),
                          border: Border.all(color: tokens.borderSubtle),
                        ),
                        clipBehavior: Clip.antiAlias,
                        child: filtered.isEmpty
                            ? Padding(
                                padding: const EdgeInsets.all(14),
                                child: Text(
                                  l10n.viewerEmptyCharacters,
                                  style: Theme.of(context).textTheme.bodySmall
                                      ?.copyWith(color: tokens.inkSecondary),
                                ),
                              )
                            : ListView.separated(
                                shrinkWrap: true,
                                itemCount: filtered.length,
                                separatorBuilder: (_, _) => Divider(
                                  height: 1,
                                  color: tokens.borderSubtle,
                                ),
                                itemBuilder: (BuildContext ctx, int idx) {
                                  final ch = filtered[idx];
                                  final selected = ch.id == _selectedRoleId;
                                  final summary = ch.briefSummary;
                                  return Material(
                                    color: selected
                                        ? tokens.accentPrimarySoft
                                        : Colors.transparent,
                                    child: InkWell(
                                      key: Key('roleplay-opening-role-${ch.id}'),
                                      onTap: () => setState(() {
                                        _selectedRoleId = ch.id;
                                        _validationError = null;
                                      }),
                                      child: Padding(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 12,
                                          vertical: 9,
                                        ),
                                        child: Row(
                                          children: <Widget>[
                                            Expanded(
                                              child: Column(
                                                crossAxisAlignment:
                                                    CrossAxisAlignment.start,
                                                children: <Widget>[
                                                  Wrap(
                                                    spacing: 6,
                                                    runSpacing: 4,
                                                    crossAxisAlignment:
                                                        WrapCrossAlignment
                                                            .center,
                                                    children: <Widget>[
                                                      Text(
                                                        ch.displayName,
                                                        style: Theme.of(ctx)
                                                            .textTheme
                                                            .titleSmall
                                                            ?.copyWith(
                                                              fontSize: 13.5,
                                                              color: tokens
                                                                  .inkPrimary,
                                                              fontWeight:
                                                                  selected
                                                                  ? FontWeight
                                                                        .w600
                                                                  : FontWeight
                                                                        .w500,
                                                            ),
                                                      ),
                                                      if (ch.category
                                                          .trim()
                                                          .isNotEmpty)
                                                        YggPill(
                                                          label: ch.category
                                                              .trim(),
                                                          foreground:
                                                              tokens.inkSecondary,
                                                          background: tokens
                                                              .surfaceSubtle,
                                                          compact: true,
                                                        ),
                                                    ],
                                                  ),
                                                  if (summary.isNotEmpty) ...<Widget>[
                                                    const SizedBox(height: 3),
                                                    Text(
                                                      summary,
                                                      maxLines: 2,
                                                      overflow:
                                                          TextOverflow.ellipsis,
                                                      style: Theme.of(ctx)
                                                          .textTheme
                                                          .labelSmall
                                                          ?.copyWith(
                                                            color: tokens
                                                                .inkSecondary,
                                                            height: 1.35,
                                                          ),
                                                    ),
                                                  ],
                                                ],
                                              ),
                                            ),
                                            if (selected) ...<Widget>[
                                              const SizedBox(width: 8),
                                              Icon(
                                                YggIcons.check,
                                                size: 16,
                                                color: tokens.accentPrimary,
                                              ),
                                            ],
                                          ],
                                        ),
                                      ),
                                    ),
                                  );
                                },
                              ),
                      ),
                    ),
                  ],
                ] else ...<Widget>[
                  TextField(
                    key: const Key('roleplay-opening-custom-name'),
                    controller: _nameCtrl,
                    onChanged: (_) => setState(() {}),
                    decoration: InputDecoration(
                      labelText: l10n.playOpeningCustomNameLabel,
                      hintText: l10n.playOpeningCustomNameHint,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    key: const Key('roleplay-opening-custom-bio'),
                    controller: _bioCtrl,
                    onChanged: (_) => setState(() {}),
                    maxLines: 2,
                    decoration: InputDecoration(
                      labelText: l10n.playOpeningCustomBioLabel,
                      hintText: l10n.playOpeningCustomBioHint,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    key: const Key('roleplay-opening-custom-appearance'),
                    controller: _appearanceCtrl,
                    onChanged: (_) => setState(() {}),
                    maxLines: 2,
                    decoration: InputDecoration(
                      labelText: l10n.playOpeningCustomAppearanceLabel,
                      hintText: l10n.playOpeningCustomAppearanceHint,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                ],
                const SizedBox(height: 14),
                Text(
                  l10n.playOpeningGreetingSection,
                  style: Theme.of(context).textTheme.labelMedium?.copyWith(
                    color: tokens.inkSecondary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 6),
                Align(
                  alignment: Alignment.centerLeft,
                  child: YggSegmentedControl<RoleplayGreetingMode>(
                    key: const Key('roleplay-opening-greeting-segmented'),
                    value: _greetingMode,
                    onChanged: (RoleplayGreetingMode next) {
                      setState(() {
                        _greetingMode = next;
                        _validationError = null;
                      });
                    },
                    options: <YggSegmentedOption<RoleplayGreetingMode>>[
                      YggSegmentedOption<RoleplayGreetingMode>(
                        value: RoleplayGreetingMode.preset,
                        label: l10n.playOpeningGreetingModePreset,
                        itemKey: const Key('roleplay-opening-greeting-preset'),
                      ),
                      YggSegmentedOption<RoleplayGreetingMode>(
                        value: RoleplayGreetingMode.ai,
                        label: l10n.playOpeningGreetingModeAi,
                        itemKey: const Key('roleplay-opening-greeting-ai'),
                      ),
                      YggSegmentedOption<RoleplayGreetingMode>(
                        value: RoleplayGreetingMode.custom,
                        label: l10n.playOpeningGreetingModeCustom,
                        itemKey: const Key('roleplay-opening-greeting-custom'),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 8),
                if (_greetingMode == RoleplayGreetingMode.preset)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 11,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      color: tokens.surfaceSubtle,
                      borderRadius: BorderRadius.circular(YggRadii.sm),
                    ),
                    child: Text(
                      _effectivePresetGreeting.isNotEmpty
                          ? _effectivePresetGreeting
                          : l10n.playOpeningGreetingFallbackNotice,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkSecondary,
                        height: 1.4,
                      ),
                    ),
                  )
                else if (_greetingMode == RoleplayGreetingMode.ai)
                  TextField(
                    key: const Key('roleplay-opening-ai-hint'),
                    controller: _greetingHintCtrl,
                    decoration: InputDecoration(
                      labelText: l10n.playOpeningGreetingAiHintLabel,
                      hintText: l10n.playOpeningGreetingAiHintPlaceholder,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  )
                else
                  TextField(
                    key: const Key('roleplay-opening-custom-greeting'),
                    controller: _customGreetingCtrl,
                    minLines: 3,
                    maxLines: 5,
                    onChanged: (_) {
                      if (_validationError != null) {
                        setState(() => _validationError = null);
                      }
                    },
                    decoration: InputDecoration(
                      labelText: l10n.playOpeningGreetingCustomLabel,
                      hintText: l10n.playOpeningGreetingCustomHint,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                if (!widget.replaceActiveIfUnused) ...<Widget>[
                  const SizedBox(height: 12),
                  TextField(
                    key: const Key('roleplay-opening-save-name'),
                    controller: _saveNameCtrl,
                    decoration: InputDecoration(
                      labelText: l10n.playOpeningSaveNameLabel,
                      hintText: l10n.playOpeningSaveNameHint,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                ],
                const SizedBox(height: 10),
                Material(
                  color: tokens.surface,
                  clipBehavior: Clip.antiAlias,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(YggRadii.md),
                    side: BorderSide(color: tokens.borderSubtle),
                  ),
                  child: Theme(
                    data: Theme.of(
                      context,
                    ).copyWith(dividerColor: Colors.transparent),
                    child: ExpansionTile(
                      key: const Key('roleplay-opening-prefs-expansion'),
                      initiallyExpanded: false,
                      tilePadding: const EdgeInsets.symmetric(horizontal: 12),
                      childrenPadding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
                      leading: Icon(
                        YggIcons.playPrefs,
                        size: 16,
                        color: tokens.inkSecondary,
                      ),
                      title: Text(
                        l10n.playPrefsOpeningFoldTitle,
                        style: Theme.of(context).textTheme.labelLarge?.copyWith(
                          color: tokens.inkPrimary,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      subtitle: Text(
                        l10n.playPrefsOpeningFoldHint,
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: tokens.inkTertiary,
                        ),
                      ),
                      children: <Widget>[
                        const SizedBox(height: 4),
                        KeyedSubtree(
                          key: ValueKey<String>(
                            'opening-text-$_openingTextNorms',
                          ),
                          child: DropdownButtonFormField<String>(
                            key: const Key('opening-prefs-text-norms'),
                            initialValue: _openingTextNorms,
                            isExpanded: true,
                            decoration: InputDecoration(
                              labelText: l10n.playPrefsSectionTextNorms,
                              border: const OutlineInputBorder(),
                              isDense: true,
                            ),
                            items: <DropdownMenuItem<String>>[
                              DropdownMenuItem<String>(
                                value: 'inherit',
                                child: Text(
                                  _followTextNormsLabel(
                                    l10n,
                                    Localizations.localeOf(context),
                                  ),
                                ),
                              ),
                              DropdownMenuItem<String>(
                                value: 'off',
                                child: Text(l10n.normsBindingOff),
                              ),
                              DropdownMenuItem<String>(
                                value: 'builtin',
                                child: Text(l10n.normsBindingBuiltin),
                              ),
                              for (final p
                                  in widget.normsOverview?.textNormsPresets ??
                                      const <NormPresetModel>[])
                                if (!p.isBuiltin)
                                  DropdownMenuItem<String>(
                                    value: p.name,
                                    child: Text(p.name),
                                  ),
                              if (!const <String>{
                                    'inherit',
                                    'off',
                                    'builtin',
                                  }.contains(_openingTextNorms) &&
                                  !(widget.normsOverview?.textNormsPresets.any(
                                        (p) => p.name == _openingTextNorms,
                                      ) ??
                                      false))
                                DropdownMenuItem<String>(
                                  value: _openingTextNorms,
                                  child: Text(_openingTextNorms),
                                ),
                            ],
                            onChanged: (String? next) {
                              if (next != null) {
                                setState(() {
                                  _openingTextNorms = next;
                                  _prefsDirty = true;
                                });
                              }
                            },
                          ),
                        ),
                        const SizedBox(height: 8),
                        KeyedSubtree(
                          key: ValueKey<String>(
                            'opening-style-$_openingStylePreset',
                          ),
                          child: DropdownButtonFormField<String>(
                            key: const Key('opening-prefs-style-preset'),
                            initialValue: _openingStylePreset,
                            isExpanded: true,
                            decoration: InputDecoration(
                              labelText: l10n.playPrefsSectionStyle,
                              border: const OutlineInputBorder(),
                              isDense: true,
                            ),
                            items: <DropdownMenuItem<String>>[
                              DropdownMenuItem<String>(
                                value: '',
                                child: Text(
                                  _followStylePresetLabel(
                                    l10n,
                                    Localizations.localeOf(context),
                                  ),
                                ),
                              ),
                              DropdownMenuItem<String>(
                                value: '__off__',
                                child: Text(l10n.playPrefsStyleModeOff),
                              ),
                              DropdownMenuItem<String>(
                                value: '__custom_only__',
                                child: Text(l10n.playPrefsStyleCustomOnly),
                              ),
                              for (final p
                                  in widget.normsOverview?.stylePresets ??
                                      const <NormPresetModel>[])
                                DropdownMenuItem<String>(
                                  value: p.name,
                                  child: Text(
                                    p.localizedTitle(
                                      Localizations.localeOf(context),
                                    ),
                                  ),
                                ),
                              if (_openingStylePreset.isNotEmpty &&
                                  _openingStylePreset != '__off__' &&
                                  _openingStylePreset != '__custom_only__' &&
                                  !(widget.normsOverview?.stylePresets.any(
                                        (p) => p.name == _openingStylePreset,
                                      ) ??
                                      false))
                                DropdownMenuItem<String>(
                                  value: _openingStylePreset,
                                  child: Text(_openingStylePreset),
                                ),
                            ],
                            onChanged: (String? next) {
                              if (next != null) {
                                setState(() {
                                  _openingStylePreset = next;
                                  _prefsDirty = true;
                                });
                              }
                            },
                          ),
                        ),
                        const SizedBox(height: 6),
                        SwitchListTile(
                          key: const Key('opening-prefs-living'),
                          contentPadding: EdgeInsets.zero,
                          dense: true,
                          title: Text(l10n.playPrefsLivingTitle),
                          value: _openingLiving,
                          onChanged: (bool next) => setState(() {
                            _openingLiving = next;
                            _prefsDirty = true;
                          }),
                        ),
                        SwitchListTile(
                          key: const Key('opening-prefs-turn-options'),
                          contentPadding: EdgeInsets.zero,
                          dense: true,
                          title: Text(l10n.playPrefsTurnOptionsTitle),
                          value: _openingTurnOptions,
                          onChanged: (bool next) => setState(() {
                            _openingTurnOptions = next;
                            _prefsDirty = true;
                          }),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 14),
                Container(
                  key: const Key('roleplay-opening-preview'),
                  padding: const EdgeInsets.all(11),
                  decoration: BoxDecoration(
                    color: tokens.surfaceSubtle,
                    borderRadius: BorderRadius.circular(YggRadii.md),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        l10n.playOpeningPreviewSection,
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: tokens.inkTertiary,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: <Widget>[
                          YggPill(
                            icon: YggIcons.character,
                            label: _previewIdentityLabel(l10n),
                            foreground: tokens.inkPrimary,
                            background: tokens.surface,
                          ),
                          if (plan != null)
                            YggPill(
                              icon: YggIcons.whatIf,
                              label: plan.title,
                              foreground: tokens.inkSecondary,
                              background: tokens.surface,
                            ),
                          if (plan != null && plan.startTime.isNotEmpty)
                            YggPill(
                              icon: YggIcons.clock,
                              label: plan.startTime,
                              foreground: tokens.inkSecondary,
                              background: tokens.surface,
                            ),
                        ],
                      ),
                      if (_mode == RoleplayOpeningMode.custom &&
                          (_bioCtrl.text.trim().isNotEmpty ||
                              _appearanceCtrl.text.trim().isNotEmpty)) ...<Widget>[
                        const SizedBox(height: 6),
                        Text(
                          <String>[
                            if (_bioCtrl.text.trim().isNotEmpty)
                              _bioCtrl.text.trim(),
                            if (_appearanceCtrl.text.trim().isNotEmpty)
                              _appearanceCtrl.text.trim(),
                          ].join(' · '),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(color: tokens.inkSecondary),
                        ),
                      ] else if (plan != null &&
                          plan.summary.isNotEmpty) ...<Widget>[
                        const SizedBox(height: 6),
                        Text(
                          plan.summary,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(color: tokens.inkSecondary),
                        ),
                      ],
                    ],
                  ),
                ),
                if (_validationError != null) ...<Widget>[
                  const SizedBox(height: 8),
                  Text(
                    _validationError!,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.semanticError,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        Row(
          mainAxisAlignment: MainAxisAlignment.end,
          children: <Widget>[
            TextButton(
              onPressed: () => Navigator.of(context).pop(),
              child: Text(l10n.commonCancel),
            ),
            const SizedBox(width: 8),
            FilledButton.icon(
              key: const Key('roleplay-opening-submit-btn'),
              onPressed: () => _submit(l10n),
              icon: const Icon(YggIcons.play, size: 15),
              label: Text(
                widget.replaceActiveIfUnused
                    ? l10n.playOpeningAdjustSubmitAction
                    : l10n.playOpeningSubmitAction,
              ),
            ),
          ],
        ),
      ],
    );

    if (widget.asDialog) {
      return Dialog(
        key: const Key('roleplay-opening-dialog'),
        backgroundColor: tokens.canvas,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(YggRadii.lg),
          side: BorderSide(color: tokens.borderSubtle),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 540, maxHeight: 680),
          child: Padding(
            padding: const EdgeInsets.all(YggSpacing.lg),
            child: body,
          ),
        ),
      );
    }

    return SafeArea(
      child: Container(
        key: const Key('roleplay-opening-dialog'),
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.88,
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

class _OpeningPlanCard extends StatelessWidget {
  const _OpeningPlanCard({
    required this.plan,
    required this.selected,
    required this.onTap,
  });

  final OpeningPlanItem plan;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Material(
      color: selected ? tokens.accentPrimarySoft : tokens.surface,
      borderRadius: BorderRadius.circular(YggRadii.sm),
      child: InkWell(
        key: Key('roleplay-opening-plan-${plan.id}'),
        borderRadius: BorderRadius.circular(YggRadii.sm),
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minWidth: 140, maxWidth: 230),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(YggRadii.sm),
            border: Border.all(
              color: selected ? tokens.accentPrimary : tokens.borderSubtle,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Text(
                plan.title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelMedium?.copyWith(
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
              if (plan.startTime.isNotEmpty) ...<Widget>[
                const SizedBox(height: 2),
                Text(
                  plan.startTime,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    fontSize: 10.5,
                    color: tokens.inkTertiary,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
