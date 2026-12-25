import 'dart:convert';

import 'package:flutter/material.dart';

import '../../../bridge/ygg_bridge.dart';
import '../../../l10n/app_localizations.dart';
import '../../../models/ide_visual_models.dart';
import '../../../theme/ygg_controls.dart';
import '../../../theme/ygg_icons.dart';
import '../../../theme/ygg_tokens.dart';

/// 桌面宽屏 What-If 多世界线推演视图（委托 `core/what-if.mjs::whatIf`）。
class IdeWhatIfPanel extends StatefulWidget {
  const IdeWhatIfPanel({
    super.key,
    required this.gateway,
    required this.filesProvider,
    required this.visuals,
    required this.onOpenSource,
    this.initialExcludedEvents = const <String>[],
    this.initialResult,
  });

  final YggEngineGateway gateway;
  final Map<String, String> Function() filesProvider;
  final IdeWorldVisualsModel visuals;
  final void Function(String file, int line) onOpenSource;
  @visibleForTesting
  final List<String> initialExcludedEvents;
  @visibleForTesting
  final IdeWhatIfResultModel? initialResult;

  @override
  State<IdeWhatIfPanel> createState() => _IdeWhatIfPanelState();
}

class _IdeWhatIfPanelState extends State<IdeWhatIfPanel> {
  String _worldline = '';
  String _plan = '';
  final Set<String> _excludedEvents = <String>{};
  final Map<String, String> _branchOverrides = <String, String>{};
  final Set<String> _disabledGroups = <String>{};

  bool _running = false;
  int _simReqSeq = 0;
  bool _narrowShowResults = false;
  String? _error;
  IdeWhatIfResultModel? _result;

  @override
  void initState() {
    super.initState();
    _worldline = widget.visuals.defaultWorldlineId;
    _excludedEvents.addAll(widget.initialExcludedEvents);
    _sanitizeSelections();
    if (widget.initialResult != null) {
      _result = widget.initialResult;
    }
  }

  @override
  void didUpdateWidget(covariant IdeWhatIfPanel oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.visuals != widget.visuals) {
      _sanitizeSelections();
    }
  }

  void _sanitizeSelections() {
    final validWorldlines = widget.visuals.worldlines
        .map((w) => w.id)
        .toSet();
    if (_worldline.isNotEmpty && !validWorldlines.contains(_worldline)) {
      _worldline = widget.visuals.defaultWorldlineId;
      if (_worldline.isNotEmpty && !validWorldlines.contains(_worldline)) {
        _worldline = '';
      }
    }
    final validPlans = widget.visuals.openingPlans.map((p) => p.id).toSet();
    if (_plan.isNotEmpty && !validPlans.contains(_plan)) {
      _plan = '';
    }
    final eventsById = <String, dynamic>{
      for (final ev in widget.visuals.worldTree.nodes) ev.id: ev,
    };
    _excludedEvents.removeWhere((id) => !eventsById.containsKey(id));
    _branchOverrides.removeWhere((evId, brId) {
      final ev = eventsById[evId];
      if (ev == null) return true;
      return !ev.branches.any((b) => b.id == brId && b.id != ev.defaultBranch);
    });
    final validGroups = widget.visuals.characterProfiles
        .map((g) => g.groupId)
        .toSet();
    _disabledGroups.removeWhere((gid) => !validGroups.contains(gid));
  }

  Future<void> _runSimulation() async {
    final seq = ++_simReqSeq;
    setState(() {
      _running = true;
      _error = null;
    });
    try {
      final options = <String, Object?>{
        if (_worldline.isNotEmpty) 'worldline': _worldline,
        if (_plan.isNotEmpty) 'plan': _plan,
        'excludedEvents': _excludedEvents.toList(),
        'branches': _branchOverrides,
        'disabledGroups': _disabledGroups.toList(),
      };
      final raw = await widget.gateway.ideRunWhatIf(
        filesJson: jsonEncode(widget.filesProvider()),
        optionsJson: jsonEncode(options),
      );
      final parsed = IdeWhatIfResultModel.parse(raw);
      if (!mounted || seq != _simReqSeq) return;
      setState(() {
        _result = parsed;
        _running = false;
        _narrowShowResults = true;
      });
    } catch (err) {
      if (!mounted || seq != _simReqSeq) return;
      setState(() {
        _error = err.toString();
        _running = false;
      });
    }
  }

  void _resetControls() {
    if (_running) return;
    setState(() {
      _worldline = widget.visuals.defaultWorldlineId;
      _plan = '';
      _excludedEvents.clear();
      _branchOverrides.clear();
      _disabledGroups.clear();
      _result = null;
      _error = null;
      _sanitizeSelections();
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final events = widget.visuals.worldTree.nodes;
    final multiBranchEvents = events
        .where((e) => e.branches.length > 1)
        .toList();
    final groups = widget.visuals.characterProfiles;

    Widget buildControlPanel({required bool isWide}) {
      return Container(
        width: isWide ? 300 : double.infinity,
        decoration: BoxDecoration(
          color: tokens.surfaceElevated,
          border: isWide
              ? Border(right: BorderSide(color: tokens.borderSubtle))
              : null,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Container(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 10),
              decoration: BoxDecoration(
                border: Border(
                  bottom: BorderSide(color: tokens.borderSubtle),
                ),
              ),
              child: Row(
                children: <Widget>[
                  Text(
                    l10n.ideVisWhatIfControlTitle,
                    style: Theme.of(context).textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const Spacer(),
                  TextButton(
                    key: const Key('ide-whatif-reset-btn'),
                    style: TextButton.styleFrom(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 2,
                      ),
                      minimumSize: Size.zero,
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    onPressed: _running ? null : _resetControls,
                    child: Text(
                      l10n.ideVisWhatIfReset,
                      style: TextStyle(
                        fontSize: 11.5,
                        color: tokens.inkSecondary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.all(14),
                children: <Widget>[
                  if (widget.visuals.worldlines.isNotEmpty) ...<Widget>[
                    _SectionLabel(label: l10n.ideVisWhatIfWorldline),
                    const SizedBox(height: 6),
                    DropdownButtonFormField<String>(
                      key: const Key('ide-whatif-worldline-select'),
                      initialValue:
                          widget.visuals.worldlines.any(
                            (w) => w.id == _worldline,
                          )
                          ? _worldline
                          : '',
                      isDense: true,
                      decoration: _fieldDeco(tokens),
                      items: <DropdownMenuItem<String>>[
                        DropdownMenuItem<String>(
                          value: '',
                          child: Text(l10n.ideVisAllWorldlines),
                        ),
                        for (final wl in widget.visuals.worldlines)
                          DropdownMenuItem<String>(
                            value: wl.id,
                            child: Text(wl.name),
                          ),
                      ],
                      onChanged: (String? v) =>
                          setState(() => _worldline = v ?? ''),
                    ),
                    const SizedBox(height: 14),
                  ],
                  if (widget.visuals.openingPlans.isNotEmpty) ...<Widget>[
                    _SectionLabel(label: l10n.ideVisWhatIfPlan),
                    const SizedBox(height: 6),
                    DropdownButtonFormField<String>(
                      key: const Key('ide-whatif-plan-select'),
                      initialValue:
                          widget.visuals.openingPlans.any((p) => p.id == _plan)
                          ? _plan
                          : '',
                      isDense: true,
                      decoration: _fieldDeco(tokens),
                      items: <DropdownMenuItem<String>>[
                        DropdownMenuItem<String>(
                          value: '',
                          child: Text(l10n.ideVisWhatIfPlanDefault),
                        ),
                        for (final pl in widget.visuals.openingPlans)
                          DropdownMenuItem<String>(
                            value: pl.id,
                            child: Text(pl.id),
                          ),
                      ],
                      onChanged: (String? v) => setState(() => _plan = v ?? ''),
                    ),
                    const SizedBox(height: 14),
                  ],
                  // 排除事件多选
                  _SectionLabel(
                    label:
                        '${l10n.ideVisWhatIfExcluded} (${_excludedEvents.length})',
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 5,
                    runSpacing: 5,
                    children: events.take(24).map((ev) {
                      final sel = _excludedEvents.contains(ev.id);
                      return FilterChip(
                        key: Key('ide-whatif-exclude-${ev.id}'),
                        label: Text(
                          ev.title,
                          style: const TextStyle(fontSize: 11),
                        ),
                        selected: sel,
                        visualDensity: VisualDensity.compact,
                        onSelected: (bool v) {
                          setState(() {
                            if (v) {
                              _excludedEvents.add(ev.id);
                              _branchOverrides.remove(ev.id);
                            } else {
                              _excludedEvents.remove(ev.id);
                            }
                          });
                        },
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 14),
                  // 指定分支覆写
                  if (multiBranchEvents.isNotEmpty) ...<Widget>[
                    _SectionLabel(
                      label:
                          '${l10n.ideVisWhatIfBranches} (${_branchOverrides.length})',
                    ),
                    const SizedBox(height: 6),
                    for (final ev in multiBranchEvents.take(8))
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Row(
                          children: <Widget>[
                            Expanded(
                              child: Text(
                                ev.title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: Theme.of(context).textTheme.bodySmall
                                    ?.copyWith(color: tokens.inkPrimary),
                              ),
                            ),
                            const SizedBox(width: 8),
                            DropdownButton<String>(
                              value:
                                  ev.branches.any(
                                    (b) =>
                                        b.id == _branchOverrides[ev.id] &&
                                        b.id != ev.defaultBranch,
                                  )
                                  ? (_branchOverrides[ev.id] ?? '')
                                  : '',
                              isDense: true,
                              underline: const SizedBox.shrink(),
                              style: Theme.of(context).textTheme.labelSmall
                                  ?.copyWith(color: tokens.inkPrimary),
                              items: <DropdownMenuItem<String>>[
                                DropdownMenuItem<String>(
                                  value: '',
                                  child: Text(
                                    ev.defaultBranch.isNotEmpty
                                        ? '${ev.defaultBranch} (${l10n.ideVisNodeDefaultBranch})'
                                        : l10n.ideVisNodeDefaultBranch,
                                  ),
                                ),
                                for (final br in ev.branches)
                                  if (br.id != ev.defaultBranch)
                                    DropdownMenuItem<String>(
                                      value: br.id,
                                      child: Text(br.id),
                                    ),
                              ],
                              onChanged: (String? v) {
                                setState(() {
                                  if (v == null || v.isEmpty) {
                                    _branchOverrides.remove(ev.id);
                                  } else {
                                    _excludedEvents.remove(ev.id);
                                    _branchOverrides[ev.id] = v;
                                  }
                                });
                              },
                            ),
                          ],
                        ),
                      ),
                    const SizedBox(height: 10),
                  ],
                  // 停用角色组多选
                  if (groups.isNotEmpty) ...<Widget>[
                    _SectionLabel(
                      label:
                          '${l10n.ideVisWhatIfDisabledGroups} (${_disabledGroups.length})',
                    ),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 5,
                      runSpacing: 5,
                      children: groups.take(18).map((g) {
                        final sel = _disabledGroups.contains(g.groupId);
                        return FilterChip(
                          key: Key('ide-whatif-disable-${g.groupId}'),
                          label: Text(
                            g.displayName,
                            style: const TextStyle(fontSize: 11),
                          ),
                          selected: sel,
                          visualDensity: VisualDensity.compact,
                          onSelected: (bool v) {
                            setState(() {
                              if (v) {
                                _disabledGroups.add(g.groupId);
                              } else {
                                _disabledGroups.remove(g.groupId);
                              }
                            });
                          },
                        );
                      }).toList(),
                    ),
                  ],
                ],
              ),
            ),
            // 运行按钮
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                border: Border(top: BorderSide(color: tokens.borderSubtle)),
              ),
              child: FilledButton.icon(
                key: const Key('ide-whatif-run-btn'),
                onPressed: _running ? null : _runSimulation,
                icon: _running
                    ? const SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(YggIcons.whatIf, size: 15),
                label: Text(l10n.ideVisWhatIfRun),
              ),
            ),
          ],
        ),
      );
    }

    return Container(
      key: const Key('ide-vis-what-if'),
      color: tokens.canvas,
      child: LayoutBuilder(
        builder: (BuildContext ctx, BoxConstraints box) {
          if (box.maxWidth >= 740) {
            return Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                buildControlPanel(isWide: true),
                Expanded(child: _buildResultStage(context, l10n, tokens)),
              ],
            );
          }
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Container(
                height: 40,
                padding: const EdgeInsets.symmetric(horizontal: 10),
                decoration: BoxDecoration(
                  color: tokens.surfaceElevated,
                  border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
                ),
                child: Row(
                  children: <Widget>[
                    YggSegmentedControl<bool>(
                      compact: true,
                      value: _narrowShowResults,
                      onChanged: (bool v) =>
                          setState(() => _narrowShowResults = v),
                      options: <YggSegmentedOption<bool>>[
                        YggSegmentedOption<bool>(
                          value: false,
                          label: l10n.ideVisNarrowParams,
                        ),
                        YggSegmentedOption<bool>(
                          value: true,
                          label: l10n.ideVisNarrowResults,
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              Expanded(
                child: _narrowShowResults
                    ? _buildResultStage(context, l10n, tokens)
                    : buildControlPanel(isWide: false),
              ),
            ],
          );
        },
      ),
    );
  }

  InputDecoration _fieldDeco(YggThemeTokens tokens) {
    return InputDecoration(
      isDense: true,
      filled: true,
      fillColor: tokens.surface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(YggRadii.sm),
        borderSide: BorderSide(color: tokens.borderSubtle),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(YggRadii.sm),
        borderSide: BorderSide(color: tokens.borderSubtle),
      ),
    );
  }

  Widget _buildResultStage(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            _error!,
            style: Theme.of(context).textTheme.bodyMedium?.copyWith(
              color: tokens.semanticError,
            ),
          ),
        ),
      );
    }
    final res = _result;
    if (res == null) {
      if (_running) {
        return Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              CircularProgressIndicator(color: tokens.accentPrimary),
              const SizedBox(height: 12),
              Text(
                l10n.ideVisLoading,
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: tokens.inkSecondary,
                ),
              ),
            ],
          ),
        );
      }
      return Center(
        key: const Key('ide-whatif-idle-empty'),
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(YggIcons.whatIf, size: 28, color: tokens.inkTertiary),
              const SizedBox(height: 10),
              Text(
                l10n.ideVisWhatIfIdleNotice,
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: tokens.inkSecondary,
                ),
              ),
            ],
          ),
        ),
      );
    }

    return ListView(
      padding: const EdgeInsets.all(20),
      children: <Widget>[
        // 顶部统计胶囊栏
        Wrap(
          spacing: 8,
          runSpacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: <Widget>[
            _StatPill(
              label: l10n.ideVisWhatIfStatRemoved(res.removed.length),
              count: res.removed.length,
              activeColor: tokens.semanticError,
            ),
            _StatPill(
              label: l10n.ideVisWhatIfStatAdded(res.added.length),
              count: res.added.length,
              activeColor: tokens.semanticSuccess,
            ),
            _StatPill(
              label: l10n.ideVisWhatIfStatBranch(res.branchChanged.length),
              count: res.branchChanged.length,
              activeColor: tokens.semanticWarning,
            ),
            _StatPill(
              label: l10n.ideVisWhatIfStatStopped(res.statusChanged.length),
              count: res.statusChanged.length,
              activeColor: tokens.semanticWarning,
            ),
            _StatPill(
              label: l10n.ideVisWhatIfStatChars(res.affectedCharacters.length),
              count: res.affectedCharacters.length,
              activeColor: tokens.semanticInfo,
            ),
            if (res.axisEnd.isNotEmpty)
              Text(
                l10n.ideVisWhatIfAxisEnd(res.axisEnd),
                style: yggMonoTextStyle(
                  base: Theme.of(context).textTheme.labelSmall,
                  platform: Theme.of(context).platform,
                  color: tokens.inkTertiary,
                ),
              ),
          ],
        ),
        const SizedBox(height: 16),
        if (!res.hasAnyDiff && res.anomalies.isEmpty)
          Container(
            padding: const EdgeInsets.all(24),
            decoration: BoxDecoration(
              color: tokens.surface,
              borderRadius: BorderRadius.circular(YggRadii.md),
              border: Border.all(color: tokens.borderSubtle),
            ),
            child: Text(
              l10n.ideVisWhatIfNoDiff,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                color: tokens.inkSecondary,
              ),
            ),
          ),
        if (res.removed.isNotEmpty) ...<Widget>[
          _DiffSectionHeader(
            title: l10n.ideVisWhatIfSectionRemoved,
            color: tokens.semanticError,
          ),
          for (final item in res.removed)
            _EventDiffCard(
              item: item,
              accent: tokens.semanticError,
              badge: item.reason,
              openLabel: l10n.ideVisOpenSource,
              onOpenSource: widget.onOpenSource,
            ),
          const SizedBox(height: 12),
        ],
        if (res.added.isNotEmpty) ...<Widget>[
          _DiffSectionHeader(
            title: l10n.ideVisWhatIfSectionAdded,
            color: tokens.semanticSuccess,
          ),
          for (final item in res.added)
            _EventDiffCard(
              item: item,
              accent: tokens.semanticSuccess,
              badge: item.reason,
              openLabel: l10n.ideVisOpenSource,
              onOpenSource: widget.onOpenSource,
            ),
          const SizedBox(height: 12),
        ],
        if (res.branchChanged.isNotEmpty) ...<Widget>[
          _DiffSectionHeader(
            title: l10n.ideVisWhatIfSectionBranch,
            color: tokens.semanticWarning,
          ),
          for (final item in res.branchChanged)
            _EventDiffCard(
              item: item,
              accent: tokens.semanticWarning,
              badge: '${item.defaultBranch} → ${item.ifBranch}',
              openLabel: l10n.ideVisOpenSource,
              onOpenSource: widget.onOpenSource,
            ),
          const SizedBox(height: 12),
        ],
        if (res.statusChanged.isNotEmpty) ...<Widget>[
          _DiffSectionHeader(
            title: l10n.ideVisWhatIfSectionStopped,
            color: tokens.semanticWarning,
          ),
          for (final ch in res.statusChanged)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: tokens.surface,
                borderRadius: BorderRadius.circular(YggRadii.md),
                border: Border.all(
                  color: tokens.semanticWarning.withValues(alpha: 0.4),
                ),
              ),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          ch.chainId,
                          style: Theme.of(context).textTheme.titleSmall
                              ?.copyWith(fontWeight: FontWeight.w600),
                        ),
                        if (ch.summary.isNotEmpty)
                          Text(
                            ch.summary,
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: tokens.inkSecondary),
                          ),
                      ],
                    ),
                  ),
                  if (ch.file.isNotEmpty)
                    TextButton(
                      onPressed: () => widget.onOpenSource(ch.file, ch.line),
                      child: Text(l10n.ideVisOpenSource),
                    ),
                ],
              ),
            ),
          const SizedBox(height: 12),
        ],
        if (res.affectedCharacters.isNotEmpty) ...<Widget>[
          _DiffSectionHeader(
            title: l10n.ideVisWhatIfSectionChars,
            color: tokens.semanticInfo,
          ),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: res.affectedCharacters.map((ch) {
              return InkWell(
                borderRadius: BorderRadius.circular(YggRadii.sm),
                onTap: ch.file.isNotEmpty
                    ? () => widget.onOpenSource(ch.file, ch.line)
                    : null,
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 7,
                  ),
                  decoration: BoxDecoration(
                    color: tokens.surface,
                    borderRadius: BorderRadius.circular(YggRadii.sm),
                    border: Border.all(color: tokens.borderSubtle),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Text(
                        ch.displayName,
                        style: Theme.of(context).textTheme.labelMedium
                            ?.copyWith(fontWeight: FontWeight.w600),
                      ),
                      Text(
                        ch.reasons.join(' · '),
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: tokens.inkSecondary,
                          fontSize: 10.5,
                        ),
                      ),
                    ],
                  ),
                ),
              );
            }).toList(),
          ),
        ],
        if (res.anomalies.isNotEmpty) ...<Widget>[
          const SizedBox(height: 14),
          _DiffSectionHeader(
            title: l10n.ideVisWhatIfSectionAnomalies,
            color: tokens.semanticError,
          ),
          for (final a in res.anomalies)
            Container(
              margin: const EdgeInsets.only(bottom: 6),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: tokens.semanticError.withValues(alpha: 0.08),
                borderRadius: BorderRadius.circular(YggRadii.sm),
              ),
              child: Text(
                '[${a.rule}] ${a.message}',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: tokens.semanticError,
                ),
              ),
            ),
        ],
      ],
    );
  }
}

class _SectionLabel extends StatelessWidget {
  const _SectionLabel({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Text(
      label,
      style: Theme.of(context).textTheme.labelSmall?.copyWith(
        color: tokens.inkSecondary,
        fontWeight: FontWeight.w600,
      ),
    );
  }
}

class _StatPill extends StatelessWidget {
  const _StatPill({
    required this.label,
    required this.count,
    required this.activeColor,
  });

  final String label;
  final int count;
  final Color activeColor;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final active = count > 0;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: active
            ? activeColor.withValues(alpha: 0.12)
            : tokens.surfaceSubtle,
        borderRadius: BorderRadius.circular(YggRadii.pill),
      ),
      child: Text(
        label,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          color: active ? activeColor : tokens.inkSecondary,
          fontWeight: active ? FontWeight.w600 : FontWeight.w500,
        ),
      ),
    );
  }
}

class _DiffSectionHeader extends StatelessWidget {
  const _DiffSectionHeader({required this.title, required this.color});

  final String title;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        children: <Widget>[
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          ),
          const SizedBox(width: 8),
          Text(
            title,
            style: Theme.of(context).textTheme.titleSmall?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}

class _EventDiffCard extends StatelessWidget {
  const _EventDiffCard({
    required this.item,
    required this.accent,
    required this.badge,
    required this.openLabel,
    required this.onOpenSource,
  });

  final IdeWhatIfEventDiff item;
  final Color accent;
  final String badge;
  final String openLabel;
  final void Function(String file, int line) onOpenSource;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Container(
      key: Key('ide-whatif-diff-card-${item.id}'),
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: tokens.surface,
        borderRadius: BorderRadius.circular(YggRadii.md),
        border: Border.all(color: accent.withValues(alpha: 0.35)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Text(
                      item.title,
                      style: Theme.of(context).textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (badge.isNotEmpty) ...<Widget>[
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 1.5,
                        ),
                        decoration: BoxDecoration(
                          color: accent.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: Text(
                          badge,
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(
                                fontSize: 10.5,
                                color: accent,
                                fontWeight: FontWeight.w600,
                              ),
                        ),
                      ),
                    ],
                  ],
                ),
                if (item.earliest.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 3),
                  Text(
                    item.earliest,
                    style: yggMonoTextStyle(
                      base: Theme.of(context).textTheme.labelSmall,
                      platform: Theme.of(context).platform,
                      color: tokens.inkTertiary,
                    ),
                  ),
                ],
                if (item.summary.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 4),
                  Text(
                    item.summary,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (item.file.isNotEmpty)
            TextButton.icon(
              key: Key('ide-whatif-open-${item.id}'),
              onPressed: () => onOpenSource(item.file, item.line),
              icon: const Icon(YggIcons.fileCode, size: 14),
              label: Text(openLabel, style: const TextStyle(fontSize: 11.5)),
            ),
        ],
      ),
    );
  }
}
