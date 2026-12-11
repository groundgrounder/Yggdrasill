import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../bridge/ygg_bridge.dart';
import '../../../l10n/app_localizations.dart';
import '../../../models/ide_visual_models.dart';
import '../../../theme/ygg_controls.dart';
import '../../../theme/ygg_icons.dart';
import '../../../theme/ygg_tokens.dart';

/// 桌面宽屏动态上下文路由预览视图（委托 `core/context-preview-core.mjs::previewContextCore`）。
class IdeContextPreviewPanel extends StatefulWidget {
  const IdeContextPreviewPanel({
    super.key,
    required this.gateway,
    required this.filesProvider,
    required this.visuals,
    required this.onOpenSource,
    this.initialInputText = '',
    this.initialPreview,
  });

  final YggEngineGateway gateway;
  final Map<String, String> Function() filesProvider;
  final IdeWorldVisualsModel visuals;
  final void Function(String file, int line) onOpenSource;
  final String initialInputText;
  final IdeContextPreviewModel? initialPreview;

  @override
  State<IdeContextPreviewPanel> createState() => _IdeContextPreviewPanelState();
}

class _IdeContextPreviewPanelState extends State<IdeContextPreviewPanel> {
  final TextEditingController _timeCtrl = TextEditingController();
  final TextEditingController _inputCtrl = TextEditingController();

  String _worldline = '';
  String _plan = '';
  String _location = '';
  final Set<String> _presentGroups = <String>{};
  bool _bookkeeping = false;

  bool _loading = false;
  int _previewReqSeq = 0;
  bool _narrowShowResults = false;
  String? _error;
  IdeContextPreviewModel? _preview;

  @override
  void initState() {
    super.initState();
    _worldline = widget.visuals.defaultWorldlineId;
    _inputCtrl.text = widget.initialInputText;
    _sanitizeSelections();
    if (widget.initialPreview != null) {
      _preview = widget.initialPreview;
    }
  }

  @override
  void didUpdateWidget(covariant IdeContextPreviewPanel oldWidget) {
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
    final validLocations = widget.visuals.locations
        .take(40)
        .map((l) => l.id)
        .toSet();
    if (_location.isNotEmpty && !validLocations.contains(_location)) {
      _location = '';
    }
    final validGroups = widget.visuals.characterProfiles
        .map((g) => g.groupId)
        .toSet();
    _presentGroups.removeWhere((gid) => !validGroups.contains(gid));
  }

  @override
  void dispose() {
    _timeCtrl.dispose();
    _inputCtrl.dispose();
    super.dispose();
  }

  Future<void> _runPreview() async {
    final seq = ++_previewReqSeq;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final options = <String, Object?>{
        if (_worldline.isNotEmpty) 'worldline': _worldline,
        if (_plan.isNotEmpty) 'plan': _plan,
        if (_timeCtrl.text.trim().isNotEmpty) 'time': _timeCtrl.text.trim(),
        if (_location.isNotEmpty) 'location': _location,
        if (_presentGroups.isNotEmpty) 'presentGroups': _presentGroups.toList(),
        'inputText': _inputCtrl.text.trim(),
        'bookkeeping': _bookkeeping,
      };
      final raw = await widget.gateway.idePreviewContext(
        filesJson: jsonEncode(widget.filesProvider()),
        optionsJson: jsonEncode(options),
      );
      final parsed = IdeContextPreviewModel.parse(raw);
      if (!mounted || seq != _previewReqSeq) return;
      setState(() {
        _preview = parsed;
        _loading = false;
        _narrowShowResults = true;
      });
    } catch (err) {
      if (!mounted || seq != _previewReqSeq) return;
      setState(() {
        _error = err.toString();
        _loading = false;
      });
    }
  }

  Color _sectionColor(int idx, YggThemeTokens tokens) {
    final palette = <Color>[
      tokens.accentPrimary,
      tokens.inkSecondary,
      tokens.semanticInfo,
      tokens.semanticWarning,
      tokens.inkTertiary,
      tokens.borderStrong,
    ];
    return palette[idx % palette.length];
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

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
              child: Text(
                l10n.ideVisCtxControlTitle,
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.all(14),
                children: <Widget>[
                  if (widget.visuals.worldlines.isNotEmpty) ...<Widget>[
                    _CtxLabel(text: l10n.ideVisWhatIfWorldline),
                    const SizedBox(height: 5),
                    DropdownButtonFormField<String>(
                      initialValue:
                          widget.visuals.worldlines.any(
                            (w) => w.id == _worldline,
                          )
                          ? _worldline
                          : '',
                      isDense: true,
                      decoration: _deco(tokens),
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
                    const SizedBox(height: 12),
                  ],
                  if (widget.visuals.openingPlans.isNotEmpty) ...<Widget>[
                    _CtxLabel(text: l10n.ideVisWhatIfPlan),
                    const SizedBox(height: 5),
                    DropdownButtonFormField<String>(
                      initialValue:
                          widget.visuals.openingPlans.any((p) => p.id == _plan)
                          ? _plan
                          : '',
                      isDense: true,
                      decoration: _deco(tokens),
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
                    const SizedBox(height: 12),
                  ],
                  _CtxLabel(text: l10n.ideVisCtxTimeAnchor),
                  const SizedBox(height: 5),
                  TextField(
                    key: const Key('ide-ctx-time-input'),
                    controller: _timeCtrl,
                    style: Theme.of(context).textTheme.bodySmall,
                    decoration: _deco(tokens).copyWith(
                      hintText: l10n.ideVisCtxTimeHint,
                    ),
                  ),
                  const SizedBox(height: 12),
                  if (widget.visuals.locations.isNotEmpty) ...<Widget>[
                    _CtxLabel(text: l10n.ideVisCtxLocation),
                    const SizedBox(height: 5),
                    DropdownButtonFormField<String>(
                      initialValue:
                          widget.visuals.locations
                              .take(40)
                              .any((l) => l.id == _location)
                          ? _location
                          : '',
                      isDense: true,
                      decoration: _deco(tokens),
                      items: <DropdownMenuItem<String>>[
                        DropdownMenuItem<String>(
                          value: '',
                          child: Text(l10n.ideVisCtxLocationAuto),
                        ),
                        for (final loc in widget.visuals.locations.take(40))
                          DropdownMenuItem<String>(
                            value: loc.id,
                            child: Text(loc.name),
                          ),
                      ],
                      onChanged: (String? v) =>
                          setState(() => _location = v ?? ''),
                    ),
                    const SizedBox(height: 12),
                  ],
                  if (widget.visuals.characterProfiles.isNotEmpty) ...<Widget>[
                    _CtxLabel(
                      text:
                          '${l10n.ideVisCtxPresentGroups} (${_presentGroups.length})',
                    ),
                    const SizedBox(height: 5),
                    Wrap(
                      spacing: 5,
                      runSpacing: 5,
                      children: widget.visuals.characterProfiles
                          .take(14)
                          .map((g) {
                            final sel = _presentGroups.contains(g.groupId);
                            return FilterChip(
                              label: Text(
                                g.displayName,
                                style: const TextStyle(fontSize: 11),
                              ),
                              selected: sel,
                              visualDensity: VisualDensity.compact,
                              onSelected: (bool v) {
                                setState(() {
                                  if (v) {
                                    _presentGroups.add(g.groupId);
                                  } else {
                                    _presentGroups.remove(g.groupId);
                                  }
                                });
                              },
                            );
                          })
                          .toList(),
                    ),
                    const SizedBox(height: 12),
                  ],
                  _CtxLabel(text: l10n.ideVisCtxInputLabel),
                  const SizedBox(height: 5),
                  TextField(
                    key: const Key('ide-ctx-message-input'),
                    controller: _inputCtrl,
                    minLines: 3,
                    maxLines: 5,
                    style: Theme.of(context).textTheme.bodySmall,
                    decoration: _deco(tokens).copyWith(
                      hintText: l10n.ideVisCtxInputHint,
                    ),
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: Text(
                          l10n.ideVisCtxBookkeeping,
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(color: tokens.inkPrimary),
                        ),
                      ),
                      Switch(
                        key: const Key('ide-ctx-bookkeeping-switch'),
                        value: _bookkeeping,
                        activeThumbColor: tokens.accentPrimary,
                        onChanged: (bool v) =>
                            setState(() => _bookkeeping = v),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                border: Border(top: BorderSide(color: tokens.borderSubtle)),
              ),
              child: FilledButton.icon(
                key: const Key('ide-ctx-run-btn'),
                onPressed: _loading ? null : _runPreview,
                icon: _loading
                    ? const SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(YggIcons.contextPreview, size: 15),
                label: Text(l10n.ideVisCtxRun),
              ),
            ),
          ],
        ),
      );
    }

    return Container(
      key: const Key('ide-vis-context-preview'),
      color: tokens.canvas,
      child: LayoutBuilder(
        builder: (BuildContext ctx, BoxConstraints box) {
          if (box.maxWidth >= 740) {
            return Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                buildControlPanel(isWide: true),
                Expanded(child: _buildPreviewDashboard(context, l10n, tokens)),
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
                    ? _buildPreviewDashboard(context, l10n, tokens)
                    : buildControlPanel(isWide: false),
              ),
            ],
          );
        },
      ),
    );
  }

  InputDecoration _deco(YggThemeTokens tokens) {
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

  Widget _buildPreviewDashboard(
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
    final data = _preview;
    if (data == null) {
      if (_loading) {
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
        key: const Key('ide-ctx-idle-empty'),
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(
                YggIcons.contextPreview,
                size: 28,
                color: tokens.inkTertiary,
              ),
              const SizedBox(height: 10),
              Text(
                l10n.ideVisCtxIdleNotice,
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
        // 总字符与标签占比可视化卡
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: tokens.surface,
            borderRadius: BorderRadius.circular(YggRadii.md),
            border: Border.all(color: tokens.borderSubtle),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Text(
                    l10n.ideVisCtxTotalChars(data.totalChars),
                    key: const Key('ide-ctx-total-chars'),
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                      color: tokens.inkPrimary,
                    ),
                  ),
                  const SizedBox(width: 12),
                  if (data.resolvedTime.isNotEmpty)
                    Text(
                      data.resolvedTime,
                      style: yggMonoTextStyle(
                        base: Theme.of(context).textTheme.labelSmall,
                        platform: Theme.of(context).platform,
                        color: tokens.inkTertiary,
                      ),
                    ),
                  const Spacer(),
                  OutlinedButton.icon(
                    key: const Key('ide-ctx-copy-btn'),
                    style: OutlinedButton.styleFrom(
                      side: BorderSide(color: tokens.borderSubtle),
                    ),
                    onPressed: () {
                      Clipboard.setData(ClipboardData(text: data.rendered));
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(content: Text(l10n.ideVisCtxCopiedToast)),
                      );
                    },
                    icon: const Icon(YggIcons.copy, size: 14),
                    label: Text(l10n.ideVisCtxCopy),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Text(
                l10n.ideVisCtxSectionsTitle,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.inkTertiary,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 8),
              // 堆叠占比横条
              if (data.sections.isNotEmpty) ...<Widget>[
                ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: SizedBox(
                    height: 10,
                    child: Row(
                      children: <Widget>[
                        for (var i = 0; i < data.sections.length; i++)
                          if (data.sections[i].chars > 0)
                            Expanded(
                              flex: data.sections[i].chars,
                              child: Container(
                                color: _sectionColor(i, tokens),
                              ),
                            ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                for (var i = 0; i < data.sections.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 5),
                    child: Row(
                      children: <Widget>[
                        Container(
                          width: 8,
                          height: 8,
                          decoration: BoxDecoration(
                            color: _sectionColor(i, tokens),
                            shape: BoxShape.circle,
                          ),
                        ),
                        const SizedBox(width: 8),
                        SizedBox(
                          width: 118,
                          child: Text(
                            '<${data.sections[i].tag}>',
                            style: yggMonoTextStyle(
                              base: Theme.of(context).textTheme.labelSmall,
                              platform: Theme.of(context).platform,
                              color: tokens.inkPrimary,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        Expanded(
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(3),
                            child: LinearProgressIndicator(
                              value: data.sections[i].ratio.clamp(0.0, 1.0),
                              minHeight: 6,
                              backgroundColor: tokens.surfaceSubtle,
                              valueColor: AlwaysStoppedAnimation<Color>(
                                _sectionColor(i, tokens),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        SizedBox(
                          width: 96,
                          child: Text(
                            '${data.sections[i].chars} (${(data.sections[i].ratio * 100).toStringAsFixed(1)}%)',
                            textAlign: TextAlign.right,
                            style: yggMonoTextStyle(
                              base: Theme.of(context).textTheme.labelSmall,
                              platform: Theme.of(context).platform,
                              color: tokens.inkSecondary,
                              fontSize: 10.5,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 14),
        // 命中明细（可一键打开源码）
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: tokens.surface,
            borderRadius: BorderRadius.circular(YggRadii.md),
            border: Border.all(color: tokens.borderSubtle),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text(
                l10n.ideVisCtxHitsTitle,
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 10),
              _HitGroupRow(
                label: l10n.ideVisCtxHitExperienced,
                items: data.experiencedEvents,
                accent: tokens.inkPrimary,
                onOpenSource: widget.onOpenSource,
              ),
              _HitGroupRow(
                label: l10n.ideVisCtxHitCandidates,
                items: data.candidateEvents,
                accent: tokens.semanticWarning,
                onOpenSource: widget.onOpenSource,
              ),
              _HitGroupRow(
                label: l10n.ideVisCtxHitCharacters,
                items: data.hitCharacters,
                accent: tokens.semanticInfo,
                onOpenSource: widget.onOpenSource,
              ),
              _HitGroupRow(
                label: l10n.ideVisCtxHitEntries,
                items: data.hitEntries,
                accent: tokens.inkSecondary,
                onOpenSource: widget.onOpenSource,
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        // 完整渲染上下文正文
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: tokens.surface,
            borderRadius: BorderRadius.circular(YggRadii.md),
            border: Border.all(color: tokens.borderSubtle),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text(
                l10n.ideVisCtxRenderedTitle,
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 10),
              SelectableText(
                data.rendered,
                key: const Key('ide-ctx-rendered-text'),
                style: yggMonoTextStyle(
                  base: Theme.of(context).textTheme.bodySmall,
                  platform: Theme.of(context).platform,
                  fontSize: 12,
                  height: 1.55,
                  color: tokens.inkPrimary,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _CtxLabel extends StatelessWidget {
  const _CtxLabel({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Text(
      text,
      style: Theme.of(context).textTheme.labelSmall?.copyWith(
        color: context.yggTokens.inkSecondary,
        fontWeight: FontWeight.w600,
      ),
    );
  }
}

class _HitGroupRow extends StatelessWidget {
  const _HitGroupRow({
    required this.label,
    required this.items,
    required this.accent,
    required this.onOpenSource,
  });

  final String label;
  final List<IdeContextHitItem> items;
  final Color accent;
  final void Function(String file, int line) onOpenSource;

  @override
  Widget build(BuildContext context) {
    if (items.isEmpty) return const SizedBox.shrink();
    final tokens = context.yggTokens;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            '$label (${items.length})',
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              color: tokens.inkTertiary,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 5),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: items.take(20).map((it) {
              return InkWell(
                borderRadius: BorderRadius.circular(YggRadii.sm),
                onTap: it.file.isNotEmpty
                    ? () => onOpenSource(it.file, it.line)
                    : null,
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: accent.withValues(alpha: 0.10),
                    borderRadius: BorderRadius.circular(YggRadii.sm),
                    border: Border.all(color: accent.withValues(alpha: 0.28)),
                  ),
                  child: Text(
                    it.chars > 0 ? '${it.title} · ${it.chars}' : it.title,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkPrimary,
                      fontSize: 11,
                    ),
                  ),
                ),
              );
            }).toList(),
          ),
        ],
      ),
    );
  }
}
