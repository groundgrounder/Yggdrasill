import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/novel_models.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';

/// 章节锚点与场景大纲配置抽屉：数据源实时来自只读世界图谱。
class NovelAnchorSheet extends StatefulWidget {
  const NovelAnchorSheet({
    super.key,
    required this.initialAnchor,
    required this.graph,
  });

  final NovelAnchorModel initialAnchor;
  final WorldGraphModel? graph;

  @override
  State<NovelAnchorSheet> createState() => _NovelAnchorSheetState();
}

class _NovelAnchorSheetState extends State<NovelAnchorSheet> {
  String? _worldlineId;
  String? _anchorEventId;
  String? _povGroupId;
  String? _targetEventId;
  late final TextEditingController _timeCtrl;
  late final TextEditingController _outlineCtrl;

  @override
  void initState() {
    super.initState();
    _worldlineId = widget.initialAnchor.worldlineId;
    _anchorEventId = widget.initialAnchor.anchorEventId;
    _povGroupId = widget.initialAnchor.povGroupId;
    _targetEventId = widget.initialAnchor.targetEventId;
    _timeCtrl = TextEditingController(
      text: widget.initialAnchor.anchorTime ?? widget.graph?.currentTime ?? '',
    );
    _outlineCtrl = TextEditingController(
      text: widget.initialAnchor.sceneOutline,
    );
  }

  @override
  void dispose() {
    _timeCtrl.dispose();
    _outlineCtrl.dispose();
    super.dispose();
  }

  void _save() {
    final time = _timeCtrl.text.trim();
    final updated = NovelAnchorModel(
      worldlineId: _worldlineId,
      anchorTime: time.isEmpty ? null : time,
      anchorEventId: _anchorEventId,
      povGroupId: _povGroupId,
      targetEventId: _targetEventId,
      sceneOutline: _outlineCtrl.text.trim(),
    );
    Navigator.of(context).pop(updated);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final graph = widget.graph;
    final worldlines = graph?.worldlines ?? const <WorldlineItem>[];
    final events = graph?.events ?? const <WorldEventNode>[];
    final characters = graph?.characters ?? const <WorldCharacterGroup>[];

    final validWorldline =
        _worldlineId != null && worldlines.any((w) => w.id == _worldlineId)
        ? _worldlineId
        : null;
    final validAnchorEvent =
        _anchorEventId != null && events.any((e) => e.id == _anchorEventId)
        ? _anchorEventId
        : null;
    final validPov =
        _povGroupId != null && characters.any((c) => c.id == _povGroupId)
        ? _povGroupId
        : null;
    final validTargetEvent =
        _targetEventId != null && events.any((e) => e.id == _targetEventId)
        ? _targetEventId
        : null;

    return SafeArea(
      child: Padding(
        padding: EdgeInsets.only(
          bottom: MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Container(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * 0.85,
          ),
          decoration: BoxDecoration(
            color: tokens.canvas,
            borderRadius: const BorderRadius.vertical(
              top: Radius.circular(YggRadii.lg),
            ),
            border: Border(top: BorderSide(color: tokens.borderSubtle)),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  YggSpacing.lg,
                  YggSpacing.md,
                  YggSpacing.sm,
                  YggSpacing.sm,
                ),
                child: Row(
                  children: <Widget>[
                    Icon(
                      YggIcons.play,
                      size: 20,
                      color: tokens.inkPrimary,
                    ),
                    const SizedBox(width: YggSpacing.sm),
                    Expanded(
                      child: Text(
                        l10n.novelAnchorSheetTitle,
                        style: Theme.of(context).textTheme.titleLarge,
                      ),
                    ),
                    IconButton(
                      onPressed: () => Navigator.of(context).pop(),
                      icon: const Icon(YggIcons.close, size: 18),
                    ),
                  ],
                ),
              ),
              Divider(height: 1, color: tokens.borderSubtle),
              Flexible(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(YggSpacing.lg),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      if (worldlines.isNotEmpty) ...<Widget>[
                        DropdownButtonFormField<String?>(
                          key: const Key('anchor-worldline-dropdown'),
                          initialValue: validWorldline,
                          isExpanded: true,
                          decoration: InputDecoration(
                            labelText: l10n.novelAnchorFieldWorldline,
                            border: const OutlineInputBorder(),
                            isDense: true,
                          ),
                          items: <DropdownMenuItem<String?>>[
                            DropdownMenuItem<String?>(
                              value: null,
                              child: Text(l10n.stateLabelWorldlineDefault),
                            ),
                            for (final wl in worldlines)
                              DropdownMenuItem<String?>(
                                value: wl.id,
                                child: Text(
                                  wl.name,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                          ],
                          onChanged: (String? v) =>
                              setState(() => _worldlineId = v),
                        ),
                        const SizedBox(height: YggSpacing.md),
                      ],
                      TextField(
                        key: const Key('anchor-time-field'),
                        controller: _timeCtrl,
                        decoration: InputDecoration(
                          labelText: l10n.novelAnchorFieldTime,
                          border: const OutlineInputBorder(),
                          isDense: true,
                        ),
                      ),
                      const SizedBox(height: YggSpacing.md),
                      if (events.isNotEmpty) ...<Widget>[
                        DropdownButtonFormField<String?>(
                          key: const Key('anchor-event-dropdown'),
                          initialValue: validAnchorEvent,
                          isExpanded: true,
                          decoration: InputDecoration(
                            labelText: l10n.novelAnchorFieldEvent,
                            border: const OutlineInputBorder(),
                            isDense: true,
                          ),
                          items: <DropdownMenuItem<String?>>[
                            DropdownMenuItem<String?>(
                              value: null,
                              child: Text(l10n.novelAnchorOptionNone),
                            ),
                            for (final ev in events)
                              DropdownMenuItem<String?>(
                                value: ev.id,
                                child: Text(
                                  ev.earliestTime.isNotEmpty
                                      ? '${ev.title}（${ev.earliestTime}）'
                                      : ev.title,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                          ],
                          onChanged: (String? v) {
                            setState(() {
                              _anchorEventId = v;
                              if (v != null) {
                                final found = events.firstWhere(
                                  (e) => e.id == v,
                                );
                                final t =
                                    found.actualTime ?? found.earliestTime;
                                if (t.isNotEmpty) {
                                  _timeCtrl.text = t;
                                }
                              }
                            });
                          },
                        ),
                        const SizedBox(height: YggSpacing.md),
                      ],
                      DropdownButtonFormField<String?>(
                        key: const Key('anchor-pov-dropdown'),
                        initialValue: validPov,
                        isExpanded: true,
                        decoration: InputDecoration(
                          labelText: l10n.novelAnchorFieldPov,
                          border: const OutlineInputBorder(),
                          isDense: true,
                        ),
                        items: <DropdownMenuItem<String?>>[
                          DropdownMenuItem<String?>(
                            value: null,
                            child: Text(l10n.novelAnchorOmniscient),
                          ),
                          for (final ch in characters)
                            DropdownMenuItem<String?>(
                              value: ch.id,
                              child: Text(
                                ch.displayName,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                        ],
                        onChanged: (String? v) =>
                            setState(() => _povGroupId = v),
                      ),
                      const SizedBox(height: YggSpacing.md),
                      if (events.isNotEmpty) ...<Widget>[
                        DropdownButtonFormField<String?>(
                          key: const Key('anchor-target-event-dropdown'),
                          initialValue: validTargetEvent,
                          isExpanded: true,
                          decoration: InputDecoration(
                            labelText: l10n.novelAnchorFieldTargetEvent,
                            border: const OutlineInputBorder(),
                            isDense: true,
                          ),
                          items: <DropdownMenuItem<String?>>[
                            DropdownMenuItem<String?>(
                              value: null,
                              child: Text(l10n.novelAnchorOptionNone),
                            ),
                            for (final ev in events)
                              DropdownMenuItem<String?>(
                                value: ev.id,
                                child: Text(
                                  ev.title,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                          ],
                          onChanged: (String? v) =>
                              setState(() => _targetEventId = v),
                        ),
                        const SizedBox(height: YggSpacing.md),
                      ],
                      TextField(
                        key: const Key('anchor-outline-field'),
                        controller: _outlineCtrl,
                        maxLines: 4,
                        decoration: InputDecoration(
                          labelText: l10n.novelAnchorFieldOutline,
                          hintText: l10n.novelAnchorFieldOutlineHint,
                          border: const OutlineInputBorder(),
                          alignLabelWithHint: true,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              Divider(height: 1, color: tokens.borderSubtle),
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  YggSpacing.lg,
                  YggSpacing.sm + 4,
                  YggSpacing.lg,
                  YggSpacing.md,
                ),
                child: SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    key: const Key('anchor-save-button'),
                    onPressed: _save,
                    icon: const Icon(YggIcons.check, size: 18),
                    label: Text(l10n.novelAnchorSaveAction),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
