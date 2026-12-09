import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/novel_models.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 只读「世界参考」底部 Sheet：展示当前锚点下 POV 视点可见人物与已发生事件，随时核对不切页。
class NovelWorldRefSheet extends StatelessWidget {
  const NovelWorldRefSheet({super.key, required this.povContext});

  final NovelPovContextModel povContext;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return SafeArea(
      child: Container(
        key: const Key('novel-world-ref-sheet'),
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
                    YggIcons.bookOpen,
                    size: 20,
                    color: tokens.inkPrimary,
                  ),
                  const SizedBox(width: YggSpacing.sm),
                  Expanded(
                    child: Text(
                      l10n.novelWorldRefTitle,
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
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: <Widget>[
                        YggPill(
                          label: povContext.worldline.trim().isNotEmpty
                              ? povContext.worldline
                              : l10n.stateLabelWorldlineDefault,
                          foreground: tokens.inkPrimary,
                          background: tokens.surfaceSubtle,
                        ),
                        if (povContext.anchorTime.isNotEmpty)
                          YggPill(
                            label: povContext.anchorTime,
                            foreground: tokens.inkPrimary,
                            background: tokens.surfaceSubtle,
                            borderColor: tokens.borderSubtle,
                          ),
                        YggPill(
                          label: povContext.povMode == 'pov'
                              ? l10n.novelAnchorPovLabel(
                                  povContext.povDisplayName,
                                )
                              : l10n.novelAnchorOmniscient,
                          foreground: tokens.inkPrimary,
                          background: tokens.surfaceSubtle,
                        ),
                        YggPill(
                          icon: YggIcons.eyeOff,
                          label: l10n.novelWorldRefZeroSpoilerBadge(
                            povContext.excludedFutureEventCount,
                          ),
                          foreground: tokens.inkSecondary,
                          background: tokens.surfaceSubtle,
                        ),
                      ],
                    ),
                    if (povContext.whatIfPremise.isNotEmpty) ...<Widget>[
                      const SizedBox(height: YggSpacing.md),
                      YggCard(
                        backgroundColor: tokens.surfaceSubtle,
                        child: Text(
                          povContext.whatIfPremise,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ),
                    ],
                    const SizedBox(height: YggSpacing.lg),
                    Text(
                      l10n.novelWorldRefCharactersTitle,
                      style: Theme.of(context).textTheme.labelLarge?.copyWith(
                        color: tokens.inkPrimary,
                      ),
                    ),
                    const SizedBox(height: YggSpacing.sm),
                    if (povContext.characters.isEmpty)
                      Text(
                        l10n.novelWorldRefEmptyChars,
                        style: Theme.of(context).textTheme.bodySmall,
                      )
                    else
                      for (final ch in povContext.characters)
                        Padding(
                          padding: const EdgeInsets.only(bottom: YggSpacing.sm),
                          child: YggCard(
                            backgroundColor: tokens.surface,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: <Widget>[
                                Wrap(
                                  spacing: 6,
                                  runSpacing: 4,
                                  crossAxisAlignment: WrapCrossAlignment.center,
                                  children: <Widget>[
                                    Text(
                                      ch.displayName,
                                      style: Theme.of(
                                        context,
                                      ).textTheme.titleSmall,
                                    ),
                                    if (ch.isPov)
                                      YggPill(
                                        label: l10n.novelWorldRefPovTag,
                                        foreground: tokens.inkPrimary,
                                        background: tokens.accentPrimarySoft,
                                      ),
                                    if (ch.location != null &&
                                        ch.location!.isNotEmpty)
                                      YggPill(
                                        label: ch.location!,
                                        foreground: tokens.inkSecondary,
                                        background: tokens.surfaceSubtle,
                                        borderColor: tokens.borderSubtle,
                                      ),
                                  ],
                                ),
                                if (ch.summary.isNotEmpty) ...<Widget>[
                                  const SizedBox(height: 6),
                                  Text(
                                    ch.summary,
                                    style: Theme.of(
                                      context,
                                    ).textTheme.bodySmall,
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                    const SizedBox(height: YggSpacing.md),
                    Text(
                      l10n.novelWorldRefEventsTitle,
                      style: Theme.of(context).textTheme.labelLarge?.copyWith(
                        color: tokens.inkPrimary,
                      ),
                    ),
                    const SizedBox(height: YggSpacing.sm),
                    if (povContext.occurredEvents.isEmpty)
                      Text(
                        l10n.novelWorldRefEmptyEvents,
                        style: Theme.of(context).textTheme.bodySmall,
                      )
                    else
                      for (final ev in povContext.occurredEvents)
                        Padding(
                          padding: const EdgeInsets.only(bottom: YggSpacing.sm),
                          child: YggCard(
                            backgroundColor: tokens.surface,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: <Widget>[
                                Wrap(
                                  spacing: 6,
                                  runSpacing: 4,
                                  crossAxisAlignment: WrapCrossAlignment.center,
                                  children: <Widget>[
                                    Text(
                                      ev.title,
                                      style: Theme.of(
                                        context,
                                      ).textTheme.titleSmall,
                                    ),
                                    if (ev.time.isNotEmpty)
                                      YggPill(
                                        label: ev.time,
                                        foreground: tokens.inkSecondary,
                                        background: tokens.surfaceSubtle,
                                        borderColor: tokens.borderSubtle,
                                      ),
                                    if (ev.povParticipated)
                                      YggPill(
                                        label:
                                            l10n.novelWorldRefParticipatedTag,
                                        foreground: tokens.inkPrimary,
                                        background: tokens.accentPrimarySoft,
                                      ),
                                  ],
                                ),
                                if (ev.summary.isNotEmpty) ...<Widget>[
                                  const SizedBox(height: 6),
                                  Text(
                                    ev.summary,
                                    style: Theme.of(
                                      context,
                                    ).textTheme.bodySmall,
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
