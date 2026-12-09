import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 内置技能只读目录弹窗：按通俗中文名称与直白简介展示 4 板块 15 项内置技能。
class AgentSkillsSheet extends StatefulWidget {
  const AgentSkillsSheet({
    super.key,
    required this.gateway,
    this.initialCatalog,
  });

  final YggEngineGateway gateway;
  final AgentSkillsCatalog? initialCatalog;

  @override
  State<AgentSkillsSheet> createState() => _AgentSkillsSheetState();
}

class _AgentSkillsSheetState extends State<AgentSkillsSheet> {
  AgentSkillsCatalog? _catalog;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.initialCatalog != null) {
      _catalog = widget.initialCatalog;
      _loading = false;
    } else {
      _load();
    }
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final cat = await widget.gateway.agentSkillsCatalog();
      if (!mounted) return;
      setState(() {
        _catalog = cat;
        _loading = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final catalog = _catalog;

    return Dialog(
      key: const Key('agent-skills-dialog'),
      backgroundColor: tokens.canvas,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(YggRadii.lg),
        side: BorderSide(color: tokens.borderSubtle),
      ),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 620, maxHeight: 620),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(
                YggSpacing.lg,
                YggSpacing.md,
                YggSpacing.sm + 4,
                YggSpacing.sm + 4,
              ),
              child: Row(
                children: <Widget>[
                  Icon(YggIcons.bookOpen, size: 18, color: tokens.inkPrimary),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          l10n.agentSkillsSheetTitle,
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        if (catalog != null) ...<Widget>[
                          const SizedBox(height: 2),
                          Text(
                            l10n.agentSkillsVersionBadge(
                              catalog.tag,
                              catalog.skills.length,
                            ),
                            style: Theme.of(context).textTheme.labelSmall
                                ?.copyWith(color: tokens.inkSecondary),
                          ),
                        ],
                      ],
                    ),
                  ),
                  YggChromeIconButton(
                    key: const Key('agent-skills-close-btn'),
                    icon: YggIcons.close,
                    tooltip: l10n.wbTabMenuClose,
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ],
              ),
            ),
            Divider(height: 1, color: tokens.borderSubtle),
            Flexible(
              child: _loading
                  ? Padding(
                      padding: const EdgeInsets.all(YggSpacing.xl),
                      child: Center(
                        child: CircularProgressIndicator(
                          color: tokens.accentPrimary,
                        ),
                      ),
                    )
                  : _error != null
                  ? Padding(
                      padding: const EdgeInsets.all(YggSpacing.lg),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          Text(
                            _error!,
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: tokens.semanticError),
                          ),
                          const SizedBox(height: 12),
                          OutlinedButton(
                            onPressed: _load,
                            child: Text(l10n.commonRetry),
                          ),
                        ],
                      ),
                    )
                  : ListView(
                      padding: const EdgeInsets.all(YggSpacing.md + 4),
                      children: <Widget>[
                        for (final cat in catalog!.categories) ...<Widget>[
                          _SkillCategorySection(
                            category: cat,
                            skills: catalog.skills
                                .where((s) => s.category == cat.id)
                                .toList(),
                          ),
                          const SizedBox(height: YggSpacing.md),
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

(String title, String desc) _localizedCategoryCopy(
  AppLocalizations l10n,
  AgentSkillCategory category,
) {
  switch (category.id) {
    case 'worldbuilding':
      return (
        l10n.agentSkillCatWorldbuildingTitle,
        l10n.agentSkillCatWorldbuildingDesc,
      );
    case 'play':
      return (l10n.agentSkillCatPlayTitle, l10n.agentSkillCatPlayDesc);
    case 'novel':
      return (l10n.agentSkillCatNovelTitle, l10n.agentSkillCatNovelDesc);
    case 'sillytavern':
      return (
        l10n.agentSkillCatCardExportTitle,
        l10n.agentSkillCatCardExportDesc,
      );
    default:
      return (category.displayName, category.description);
  }
}

/// 将内置技能 ID 映射为通俗中文显示名（未知 ID 回退 fallback 或原 ID）。
String localizedSkillDisplayName(
  AppLocalizations l10n,
  String skillId, {
  String? fallback,
}) {
  switch (skillId) {
    case 'ygg-guide':
      return l10n.agentSkillGuideName;
    case 'ygg-read':
      return l10n.agentSkillReadName;
    case 'ygg-foundation':
      return l10n.agentSkillFoundationName;
    case 'ygg-entries':
      return l10n.agentSkillEntriesName;
    case 'ygg-skeleton':
      return l10n.agentSkillSkeletonName;
    case 'ygg-profile':
      return l10n.agentSkillProfileName;
    case 'ygg-scenes':
      return l10n.agentSkillScenesName;
    case 'ygg-edit':
      return l10n.agentSkillEditName;
    case 'ygg-play':
      return l10n.agentSkillPlayName;
    case 'ygg-novel':
      return l10n.agentSkillNovelName;
    case 'ygg-migrate':
      return l10n.agentSkillMigrateName;
    case 'ygg-theme':
      return l10n.agentSkillThemeName;
    case 'ygg-pack':
      return l10n.agentSkillPackName;
    case 'ygg-playtest':
      return l10n.agentSkillPlaytestName;
    case 'ygg-canonize':
      return l10n.agentSkillCanonizeName;
    default:
      return fallback ?? skillId;
  }
}

(String name, String summary) _localizedSkillCopy(
  AppLocalizations l10n,
  AgentSkillSummary skill,
) {
  final name = localizedSkillDisplayName(
    l10n,
    skill.id,
    fallback: skill.displayName,
  );
  switch (skill.id) {
    case 'ygg-guide':
      return (name, l10n.agentSkillGuideSummary);
    case 'ygg-read':
      return (name, l10n.agentSkillReadSummary);
    case 'ygg-foundation':
      return (name, l10n.agentSkillFoundationSummary);
    case 'ygg-entries':
      return (name, l10n.agentSkillEntriesSummary);
    case 'ygg-skeleton':
      return (name, l10n.agentSkillSkeletonSummary);
    case 'ygg-profile':
      return (name, l10n.agentSkillProfileSummary);
    case 'ygg-scenes':
      return (name, l10n.agentSkillScenesSummary);
    case 'ygg-edit':
      return (name, l10n.agentSkillEditSummary);
    case 'ygg-play':
      return (name, l10n.agentSkillPlaySummary);
    case 'ygg-novel':
      return (name, l10n.agentSkillNovelSummary);
    case 'ygg-migrate':
      return (name, l10n.agentSkillMigrateSummary);
    case 'ygg-theme':
      return (name, l10n.agentSkillThemeSummary);
    case 'ygg-pack':
      return (name, l10n.agentSkillPackSummary);
    case 'ygg-playtest':
      return (name, l10n.agentSkillPlaytestSummary);
    case 'ygg-canonize':
      return (name, l10n.agentSkillCanonizeSummary);
    default:
      return (name, skill.summary);
  }
}

class _SkillCategorySection extends StatelessWidget {
  const _SkillCategorySection({
    required this.category,
    required this.skills,
  });

  final AgentSkillCategory category;
  final List<AgentSkillSummary> skills;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final (catTitle, catDesc) = _localizedCategoryCopy(l10n, category);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: Text(
                catTitle,
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            if (category.optional)
              YggPill(
                label: l10n.agentSkillsOptionalTag,
                foreground: tokens.inkSecondary,
                background: tokens.surfaceSubtle,
              ),
          ],
        ),
        if (catDesc.trim().isNotEmpty) ...<Widget>[
          const SizedBox(height: 2),
          Text(
            catDesc,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              color: tokens.inkSecondary,
            ),
          ),
        ],
        const SizedBox(height: 8),
        for (final skill in skills)
          Builder(
            builder: (BuildContext ctx) {
              final (skillName, skillSummary) = _localizedSkillCopy(
                l10n,
                skill,
              );
              return Container(
                key: Key('agent-skill-item-${skill.id}'),
                margin: const EdgeInsets.only(bottom: 6),
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 9,
                ),
                decoration: BoxDecoration(
                  color: tokens.surface,
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      skillName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(ctx).textTheme.bodySmall?.copyWith(
                        color: tokens.inkPrimary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (skillSummary.trim().isNotEmpty) ...<Widget>[
                      const SizedBox(height: 3),
                      Text(
                        skillSummary,
                        style: Theme.of(ctx).textTheme.labelSmall?.copyWith(
                          color: tokens.inkSecondary,
                          height: 1.4,
                        ),
                      ),
                    ],
                  ],
                ),
              );
            },
          ),
      ],
    );
  }
}
