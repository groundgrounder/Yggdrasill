import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/cli_agent_models.dart';
import '../../models/norms_models.dart';
import '../../models/novel_models.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 游玩记录一键分章润色改编成书弹窗：
/// 选存档 + 楼层区间 → 生成自动分章草案 → 流式润色生成并入库新章。
class NovelPlayAdaptDialog extends StatefulWidget {
  const NovelPlayAdaptDialog({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.worldId,
    required this.settings,
    required this.targetBranchId,
    required this.onOpenSettings,
    this.initialNormsOverview,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final String worldId;
  final AppSettings settings;
  final String targetBranchId;
  final VoidCallback onOpenSettings;
  final NormsOverviewModel? initialNormsOverview;

  @override
  State<NovelPlayAdaptDialog> createState() => _NovelPlayAdaptDialogState();
}

class _NovelPlayAdaptDialogState extends State<NovelPlayAdaptDialog> {
  final TextEditingController _fromCtrl = TextEditingController(text: '0');
  final TextEditingController _toCtrl = TextEditingController();
  final TextEditingController _styleCtrl = TextEditingController();

  List<SaveSlotSummary> _saves = const <SaveSlotSummary>[];
  String? _selectedSaveId;
  NormsOverviewModel? _normsOverview;
  String _stylePreset = kNormsFollowProject;
  bool _loadingSaves = true;
  bool _loadingPlan = false;
  bool _generating = false;
  NovelPlayAdaptPlanModel? _plan;
  int _selectedSectionIdx = 0;
  String _streamPreview = '';
  String? _error;
  String? _activeRequestId;
  StreamSubscription<LlmStreamEvent>? _sub;
  CliAgentsConfigModel _cliConfig = CliAgentsConfigModel.defaults();
  ChangeNotifier? _cliNotifier;

  @override
  void initState() {
    super.initState();
    _cliNotifier = CliAgentsConfigStore.notifierFor(widget.gateway);
    _cliNotifier!.addListener(_onCliConfigChanged);
    _cliConfig =
        CliAgentsConfigStore.peek(widget.gateway, widget.appDataDir) ??
        CliAgentsConfigModel.defaults();
    unawaited(_loadCliConfig());
    _normsOverview = widget.initialNormsOverview;
    if (_normsOverview == null) {
      unawaited(_loadNormsOverview());
    }
    _loadSaves();
  }

  Future<void> _loadNormsOverview() async {
    try {
      final raw = await widget.gateway.normsLoadOverview(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      if (!mounted) return;
      setState(() => _normsOverview = NormsOverviewModel.parse(raw));
    } catch (_) {
      // 保留回退标签，不阻断改编流程。
    }
  }

  String _followStylePresetLabel(AppLocalizations l10n, Locale locale) {
    final overview = _normsOverview;
    if (overview == null) return l10n.normsBindingFollow;
    final raw = overview.config.stylePreset;
    final current = raw == kNormsStyleUnset
        ? l10n.normsBindingUnset
        : localizedPresetLabel(overview, kNormsCategoryStyle, raw, locale);
    return l10n.normsBindingFollowWithCurrent(current);
  }

  String _encodedStylePayload() {
    return jsonEncode(<String, dynamic>{
      'style': _styleCtrl.text.trim(),
      'stylePreset': _stylePreset,
      'branchId': widget.targetBranchId,
    });
  }

  void _onCliConfigChanged() {
    final next = CliAgentsConfigStore.peek(widget.gateway, widget.appDataDir);
    if (next == null || next == _cliConfig || !mounted) return;
    setState(() => _cliConfig = next);
  }

  Future<void> _loadCliConfig() async {
    final loaded = await CliAgentsConfigStore.load(
      widget.gateway,
      widget.appDataDir,
    );
    if (!mounted || loaded == _cliConfig) return;
    setState(() => _cliConfig = loaded);
  }

  @override
  void dispose() {
    _cliNotifier?.removeListener(_onCliConfigChanged);
    final reqId = _activeRequestId;
    _activeRequestId = null;
    if (reqId != null) {
      unawaited(widget.gateway.llmCancelStream(reqId).catchError((_) => false));
    }
    _sub?.cancel();
    _fromCtrl.dispose();
    _toCtrl.dispose();
    _styleCtrl.dispose();
    super.dispose();
  }

  bool get _isModelConfigured => isRoleModelConfigured(
    settings: widget.settings,
    cliConfig: _cliConfig,
    role: CliRoleSlot.primary,
    isDesktop: mounted ? isCliAgentDesktopContext(context) : isCliAgentDesktopSupported(),
  );

  Future<void> _loadSaves() async {
    try {
      final list = await widget.gateway.storageListSaves(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      if (!mounted) return;
      final active = list.where((s) => s.isActive).firstOrNull ?? list.firstOrNull;
      setState(() {
        _saves = list;
        _selectedSaveId = active?.saveId;
        if (active != null) {
          _toCtrl.text = active.currentFloor.toString();
        }
        _loadingSaves = false;
      });
    } catch (err) {
      _activeRequestId = null;
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _loadingSaves = false;
      });
    }
  }

  Future<void> _previewPlan({int? targetSectionIndex}) async {
    setState(() {
      _loadingPlan = true;
      _error = null;
    });
    try {
      final fromFloor = int.tryParse(_fromCtrl.text.trim());
      final toFloor = int.tryParse(_toCtrl.text.trim());
      final raw = await widget.gateway.novelPreparePlayAdaptation(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        saveId: _selectedSaveId,
        fromFloor: fromFloor,
        toFloor: toFloor,
        style: _encodedStylePayload(),
        targetSectionIndex: targetSectionIndex,
      );
      final parsed = NovelPlayAdaptPlanModel.parse(raw);
      if (!mounted) return;
      setState(() {
        _plan = parsed;
        _selectedSectionIdx = targetSectionIndex ?? 0;
        _loadingPlan = false;
      });
    } catch (err) {
      _activeRequestId = null;
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _loadingPlan = false;
      });
    }
  }

  Future<void> _generateAndImport() async {
    if (_generating) return;
    if (!_isModelConfigured) {
      Navigator.of(context).pop();
      widget.onOpenSettings();
      return;
    }

    final isDesktop = isCliAgentDesktopContext(context);
    setState(() {
      _generating = true;
      _streamPreview = '';
      _error = null;
    });

    try {
      // 确保获取选中区段对应的准确 prompts
      final fromFloor = int.tryParse(_fromCtrl.text.trim());
      final toFloor = int.tryParse(_toCtrl.text.trim());
      final rawPlan = await widget.gateway.novelPreparePlayAdaptation(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        saveId: _selectedSaveId,
        fromFloor: fromFloor,
        toFloor: toFloor,
        style: _encodedStylePayload(),
        targetSectionIndex: _plan != null ? _selectedSectionIdx : null,
      );
      final activePlan = NovelPlayAdaptPlanModel.parse(rawPlan);
      final section = activePlan.selectedSection;

      final reqId = 'novel-adapt-${DateTime.now().microsecondsSinceEpoch}';
      _activeRequestId = reqId;
      final req = buildRoleLlmStreamRequest(
        requestId: reqId,
        settings: widget.settings,
        cliConfig: _cliConfig,
        appDataDir: widget.appDataDir,
        role: CliRoleSlot.primary,
        isDesktop: isDesktop,
        messages: activePlan.messages,
        temperature: widget.settings.primaryModel.temperature ?? 0.7,
        responseMode: LlmResponseMode.text,
      );

      final buf = StringBuffer();
      final completer = Completer<void>();
      _sub = widget.gateway.llmStreamChat(req).listen(
        (LlmStreamEvent ev) {
          if (ev.kind == LlmStreamEventKind.delta) {
            buf.write(ev.delta);
            if (mounted) {
              setState(() => _streamPreview = buf.toString());
            }
          } else if (ev.kind == LlmStreamEventKind.error) {
            if (!completer.isCompleted) {
              completer.completeError(ev.error ?? 'LLM Error');
            }
          } else if (ev.kind == LlmStreamEventKind.done ||
              ev.kind == LlmStreamEventKind.cancelled) {
            if (!completer.isCompleted) completer.complete();
          }
        },
        onError: (Object err) {
          if (!completer.isCompleted) completer.completeError(err);
        },
        onDone: () {
          if (!completer.isCompleted) completer.complete();
        },
      );

      await completer.future;
      _activeRequestId = null;
      if (!mounted) return;
      final content = buf.toString().trim();
      if (content.isEmpty) {
        throw StateError('Empty response');
      }

      final anchorJson = jsonEncode(<String, Object?>{
        'anchor_time': section.anchorTime.isEmpty ? null : section.anchorTime,
        'scene_outline': section.summary,
      });
      final createdRaw = await widget.gateway.novelCreateChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        branchId: widget.targetBranchId,
        title: section.title,
        anchorJson: anchorJson,
        initialContent: content,
        sourceSaveId: _selectedSaveId,
        sourceFromFloor: section.fromFloor,
        sourceToFloor: section.toFloor,
      );
      if (!mounted) return;
      Navigator.of(context).pop(NovelWorkspaceModel.parse(createdRaw));
    } catch (err) {
      _activeRequestId = null;
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _generating = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return AlertDialog(
      key: const Key('novel-adapt-dialog'),
      title: Text(l10n.novelAdaptTitle),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Text(
                l10n.novelAdaptSubtitle,
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: YggSpacing.md),
              if (_loadingSaves)
                Center(
                  child: Padding(
                    padding: const EdgeInsets.all(YggSpacing.md),
                    child: CircularProgressIndicator(
                      color: tokens.accentPrimary,
                    ),
                  ),
                )
              else ...<Widget>[
                if (_saves.isNotEmpty) ...<Widget>[
                  KeyedSubtree(
                    key: ValueKey<String>(
                      'adapt-save-${_selectedSaveId ?? ''}',
                    ),
                    child: DropdownButtonFormField<String>(
                      key: const Key('adapt-save-dropdown'),
                      initialValue: _selectedSaveId,
                      isExpanded: true,
                      decoration: InputDecoration(
                        labelText: l10n.novelAdaptSaveLabel,
                        border: const OutlineInputBorder(),
                        isDense: true,
                      ),
                      items: <DropdownMenuItem<String>>[
                        for (final s in _saves)
                          DropdownMenuItem<String>(
                            value: s.saveId,
                            child: Text(
                              s.currentFloor > 0
                                  ? '${s.name}（${l10n.libraryFloorCount(s.currentFloor)}）'
                                  : s.name,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                      ],
                      onChanged: (String? v) {
                        if (v == null) return;
                        final chosen = _saves.firstWhere((s) => s.saveId == v);
                        setState(() {
                          _selectedSaveId = v;
                          _toCtrl.text = chosen.currentFloor.toString();
                          _plan = null;
                        });
                      },
                    ),
                  ),
                  const SizedBox(height: YggSpacing.sm + 4),
                ],
                Row(
                  children: <Widget>[
                    Expanded(
                      child: TextField(
                        key: const Key('adapt-from-floor-field'),
                        controller: _fromCtrl,
                        keyboardType: TextInputType.number,
                        decoration: InputDecoration(
                          labelText: l10n.novelAdaptFromFloor,
                          border: const OutlineInputBorder(),
                          isDense: true,
                        ),
                      ),
                    ),
                    const SizedBox(width: YggSpacing.sm),
                    Expanded(
                      child: TextField(
                        key: const Key('adapt-to-floor-field'),
                        controller: _toCtrl,
                        keyboardType: TextInputType.number,
                        decoration: InputDecoration(
                          labelText: l10n.novelAdaptToFloor,
                          border: const OutlineInputBorder(),
                          isDense: true,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: YggSpacing.sm + 4),
                Builder(
                  builder: (BuildContext ctx) {
                    final styleOptions = <String>[
                      kNormsFollowProject,
                      kNormsStyleUnset,
                      for (final p
                          in _normsOverview?.stylePresets ??
                              const <NormPresetModel>[])
                        p.name,
                    ];
                    if (!styleOptions.contains(_stylePreset)) {
                      styleOptions.add(_stylePreset);
                    }
                    return KeyedSubtree(
                      key: ValueKey<String>('adapt-style-preset-$_stylePreset'),
                      child: DropdownButtonFormField<String>(
                        key: const Key('adapt-style-preset-dropdown'),
                        initialValue: _stylePreset,
                        isExpanded: true,
                        decoration: InputDecoration(
                          labelText: l10n.novelAdaptStylePresetLabel,
                          border: const OutlineInputBorder(),
                          isDense: true,
                        ),
                        items: <DropdownMenuItem<String>>[
                          for (final val in styleOptions)
                            DropdownMenuItem<String>(
                              value: val,
                              child: Text(
                                val == kNormsFollowProject
                                    ? _followStylePresetLabel(
                                        l10n,
                                        Localizations.localeOf(ctx),
                                      )
                                    : (val == kNormsStyleUnset
                                          ? l10n.playPrefsStyleModeOff
                                          : localizedPresetLabel(
                                              _normsOverview,
                                              kNormsCategoryStyle,
                                              val,
                                              Localizations.localeOf(ctx),
                                            )),
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                        ],
                        onChanged: _generating
                            ? null
                            : (String? next) {
                                if (next != null) {
                                  setState(() {
                                    _stylePreset = next;
                                    _plan = null;
                                  });
                                }
                              },
                      ),
                    );
                  },
                ),
                const SizedBox(height: YggSpacing.sm + 4),
                TextField(
                  key: const Key('adapt-style-field'),
                  controller: _styleCtrl,
                  decoration: InputDecoration(
                    labelText: l10n.novelAdaptStyleLabel,
                    hintText: l10n.novelAdaptStyleHint,
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
                const SizedBox(height: YggSpacing.sm + 4),
                OutlinedButton.icon(
                  key: const Key('adapt-preview-plan-button'),
                  onPressed: _loadingPlan || _generating ? null : _previewPlan,
                  icon: _loadingPlan
                      ? SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: tokens.accentPrimary,
                          ),
                        )
                      : const Icon(YggIcons.layoutList, size: 16),
                  label: Text(l10n.novelAdaptPreviewPlanAction),
                ),
                if (_plan != null) ...<Widget>[
                  const SizedBox(height: YggSpacing.md),
                  Text(
                    l10n.novelAdaptPlanSectionTitle,
                    style: Theme.of(context).textTheme.labelMedium?.copyWith(
                      color: tokens.inkPrimary,
                    ),
                  ),
                  const SizedBox(height: YggSpacing.xs + 2),
                  for (final sec in _plan!.plan)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: InkWell(
                        key: Key('adapt-plan-section-${sec.index}'),
                        onTap: () =>
                            setState(() => _selectedSectionIdx = sec.index),
                        borderRadius: BorderRadius.circular(YggRadii.md),
                        child: Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: _selectedSectionIdx == sec.index
                                ? tokens.accentPrimarySoft
                                : tokens.surfaceSubtle,
                            borderRadius: BorderRadius.circular(YggRadii.md),
                            border: Border.all(
                              color: _selectedSectionIdx == sec.index
                                  ? tokens.accentPrimary
                                  : tokens.borderSubtle,
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                sec.title,
                                style: Theme.of(context).textTheme.titleSmall,
                              ),
                              const SizedBox(height: 2),
                              Text(
                                l10n.novelAdaptSectionFloorSpan(
                                  sec.fromFloor,
                                  sec.toFloor,
                                  sec.floorCount,
                                ),
                                style: Theme.of(context).textTheme.labelSmall,
                              ),
                              if (sec.summary.isNotEmpty) ...<Widget>[
                                const SizedBox(height: 4),
                                Text(
                                  sec.summary,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                    ),
                ],
                if (_generating) ...<Widget>[
                  const SizedBox(height: YggSpacing.md),
                  YggCard(
                    backgroundColor: tokens.surfaceElevated,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Row(
                          children: <Widget>[
                            SizedBox(
                              width: 14,
                              height: 14,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: tokens.accentPrimary,
                              ),
                            ),
                            const SizedBox(width: 8),
                            Text(
                              l10n.novelAdaptGenerating,
                              style: Theme.of(context).textTheme.labelMedium
                                  ?.copyWith(color: tokens.inkPrimary),
                            ),
                          ],
                        ),
                        if (_streamPreview.isNotEmpty) ...<Widget>[
                          const SizedBox(height: 8),
                          Text(
                            _streamPreview,
                            maxLines: 6,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
                if (_error != null) ...<Widget>[
                  const SizedBox(height: YggSpacing.sm),
                  Text(
                    _error!,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.semanticError,
                    ),
                  ),
                ],
              ],
            ],
          ),
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: _generating ? null : () => Navigator.of(context).pop(),
          child: Text(l10n.commonCancel),
        ),
        FilledButton(
          key: const Key('adapt-generate-button'),
          onPressed: _loadingSaves || _generating ? null : _generateAndImport,
          child: Text(l10n.novelAdaptGenerateAction),
        ),
      ],
    );
  }
}
