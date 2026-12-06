import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 只读状态抽屉内容：展示当前世界线、当前时间、地点链、在场角色与简介、本局变量、活跃伏笔与近期回执。
class ReadonlyStateDrawer extends StatelessWidget {
  const ReadonlyStateDrawer({
    super.key,
    required this.graph,
    this.isSideSheet = false,
  });

  final WorldGraphModel graph;
  final bool isSideSheet;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final locationDisplay = <String>[
      if (graph.currentLocationChain.isNotEmpty)
        graph.currentLocationChain.join(' · '),
      if (graph.currentScene.isNotEmpty &&
          (graph.currentLocationChain.isEmpty ||
              graph.currentLocationChain.last != graph.currentScene))
        graph.currentScene,
    ].join(' / ');

    return SafeArea(
      child: Container(
        constraints: BoxConstraints(
          maxHeight: isSideSheet
              ? double.infinity
              : MediaQuery.sizeOf(context).height * 0.84,
        ),
        padding: const EdgeInsets.all(YggSpacing.md),
        decoration: BoxDecoration(
          color: tokens.canvas,
          borderRadius: isSideSheet
              ? BorderRadius.zero
              : const BorderRadius.vertical(top: Radius.circular(YggRadii.lg)),
          border: Border(
            top: isSideSheet
                ? BorderSide.none
                : BorderSide(color: tokens.borderSubtle),
            left: isSideSheet
                ? BorderSide(color: tokens.borderSubtle)
                : BorderSide.none,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Text(
                  l10n.stateDrawerTitle,
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const SizedBox(width: YggSpacing.sm),
                YggPill(
                  label: l10n.stateDrawerReadonlyBadge,
                  foreground: tokens.accentForest,
                  background: tokens.accentForestSoft,
                ),
                const Spacer(),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const SizedBox(height: YggSpacing.sm),
            Expanded(
              child: ListView(
                children: <Widget>[
                  YggCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          l10n.stateSectionAnchor,
                          style: Theme.of(context).textTheme.labelLarge
                              ?.copyWith(color: tokens.accentForest),
                        ),
                        const SizedBox(height: YggSpacing.sm),
                        _KeyValRow(
                          label: l10n.stateLabelWorldline,
                          value:
                              (graph.worldline != null &&
                                  graph.worldline!.isNotEmpty)
                              ? graph.worldline!
                              : l10n.stateLabelWorldlineDefault,
                        ),
                        const Divider(height: YggSpacing.md),
                        _KeyValRow(
                          label: l10n.stateLabelTime,
                          value: graph.currentTime.isEmpty
                              ? l10n.commonEmpty
                              : graph.currentTime,
                        ),
                        const Divider(height: YggSpacing.md),
                        _KeyValRow(
                          label: l10n.stateLabelLocation,
                          value: locationDisplay.isEmpty
                              ? l10n.commonEmpty
                              : locationDisplay,
                        ),
                        if (graph.receipt.isNotEmpty) ...<Widget>[
                          const SizedBox(height: YggSpacing.sm),
                          Text(
                            graph.receipt,
                            style: Theme.of(context).textTheme.labelSmall,
                          ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: YggSpacing.md),
                  YggCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          l10n.stateSectionPresent,
                          style: Theme.of(context).textTheme.labelLarge
                              ?.copyWith(color: tokens.accentForest),
                        ),
                        const SizedBox(height: YggSpacing.sm),
                        if (graph.cast.isEmpty)
                          Text(
                            l10n.commonEmpty,
                            style: Theme.of(context).textTheme.bodySmall,
                          )
                        else
                          for (final role in graph.cast) ...<Widget>[
                            Padding(
                              padding: const EdgeInsets.symmetric(vertical: 6),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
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
                                              WrapCrossAlignment.center,
                                          children: <Widget>[
                                            Text(
                                              role.displayName,
                                              style: Theme.of(
                                                context,
                                              ).textTheme.titleMedium,
                                            ),
                                            if (role.isPlayer)
                                              YggPill(
                                                label: l10n.statePlayerTag,
                                                foreground: tokens.accentAmber,
                                                background:
                                                    tokens.accentAmberSoft,
                                              ),
                                            YggPill(
                                              label: role.present
                                                  ? l10n.statePresentTag
                                                  : l10n.stateAppearedTag,
                                              foreground: role.present
                                                  ? tokens.accentForest
                                                  : tokens.inkSecondary,
                                              background: role.present
                                                  ? tokens.accentForestSoft
                                                  : tokens.surfaceSubtle,
                                            ),
                                          ],
                                        ),
                                        if (role.location != null &&
                                            role.location!.isNotEmpty) ...<
                                          Widget
                                        >[
                                          const SizedBox(height: 2),
                                          Text(
                                            role.location!,
                                            style: Theme.of(
                                              context,
                                            ).textTheme.bodySmall,
                                          ),
                                        ],
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            if (role != graph.cast.last) const Divider(),
                          ],
                      ],
                    ),
                  ),
                  if (graph.worldVariables.isNotEmpty ||
                      graph.storyFlags.isNotEmpty) ...<Widget>[
                    const SizedBox(height: YggSpacing.md),
                    YggCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            l10n.stateSectionVariables,
                            style: Theme.of(context).textTheme.labelLarge
                                ?.copyWith(color: tokens.accentForest),
                          ),
                          const SizedBox(height: YggSpacing.sm),
                          for (final entry in graph.worldVariables.entries)
                            Padding(
                              padding: const EdgeInsets.only(bottom: 6),
                              child: _KeyValRow(
                                label: entry.key,
                                value: entry.value.toString(),
                              ),
                            ),
                          for (final entry in graph.storyFlags.entries)
                            Padding(
                              padding: const EdgeInsets.only(bottom: 6),
                              child: _KeyValRow(
                                label: entry.key,
                                value: entry.value.toString(),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ],
                  if (graph.dynamicHooks.isNotEmpty) ...<Widget>[
                    const SizedBox(height: YggSpacing.md),
                    YggCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            l10n.stateSectionHooks,
                            style: Theme.of(context).textTheme.labelLarge
                                ?.copyWith(color: tokens.accentAmber),
                          ),
                          const SizedBox(height: YggSpacing.sm),
                          for (final hook in graph.dynamicHooks)
                            Padding(
                              padding: const EdgeInsets.only(bottom: 8),
                              child: Text(
                                '${hook.id} · ${hook.content}',
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            ),
                        ],
                      ),
                    ),
                  ],
                  if (graph.recentEvents.isNotEmpty) ...<Widget>[
                    const SizedBox(height: YggSpacing.md),
                    YggCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            l10n.stateSectionReceipts,
                            style: Theme.of(context).textTheme.labelLarge
                                ?.copyWith(color: tokens.accentForest),
                          ),
                          const SizedBox(height: YggSpacing.sm),
                          for (final ev in graph.recentEvents)
                            Padding(
                              padding: const EdgeInsets.only(bottom: 8),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: <Widget>[
                                  Text(
                                    '${ev.id} · ${ev.time}',
                                    style: Theme.of(
                                      context,
                                    ).textTheme.labelLarge,
                                  ),
                                  if (ev.summary.isNotEmpty)
                                    Text(
                                      ev.summary,
                                      style: Theme.of(
                                        context,
                                      ).textTheme.bodySmall,
                                    ),
                                ],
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
        ),
      ),
    );
  }
}

class _KeyValRow extends StatelessWidget {
  const _KeyValRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        SizedBox(
          width: 84,
          child: Text(label, style: Theme.of(context).textTheme.bodySmall),
        ),
        const SizedBox(width: YggSpacing.sm),
        Expanded(
          child: Text(
            value,
            style: Theme.of(
              context,
            ).textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w500),
          ),
        ),
      ],
    );
  }
}
