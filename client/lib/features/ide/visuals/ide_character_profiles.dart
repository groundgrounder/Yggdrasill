import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../../models/ide_visual_models.dart';
import '../../../theme/ygg_controls.dart';
import '../../../theme/ygg_icons.dart';
import '../../../theme/ygg_tokens.dart';

/// 桌面宽屏角色分期档案总览视图：
/// - 左栏可搜索角色组列表
/// - 右栏呈现组级 基本信息、版本切换与横向/纵向分期时间轴
/// - 直观标注每个分期的有效合并字段、相对前期的增量变化与能力继承清单，一键直达源码行
class IdeCharacterProfilesView extends StatefulWidget {
  const IdeCharacterProfilesView({
    super.key,
    required this.groups,
    required this.onOpenSource,
    this.initialGroupId,
  });

  final List<IdeCharacterProfileGroup> groups;
  final void Function(String file, int line) onOpenSource;
  final String? initialGroupId;

  @override
  State<IdeCharacterProfilesView> createState() =>
      _IdeCharacterProfilesViewState();
}

class _IdeCharacterProfilesViewState extends State<IdeCharacterProfilesView> {
  final TextEditingController _searchCtrl = TextEditingController();
  String _query = '';
  String? _selectedGroupId;
  String? _selectedVersionId;

  @override
  void initState() {
    super.initState();
    _selectedGroupId =
        widget.initialGroupId ??
        (widget.groups.isNotEmpty ? widget.groups.first.groupId : null);
  }

  @override
  void didUpdateWidget(covariant IdeCharacterProfilesView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_selectedGroupId == null && widget.groups.isNotEmpty) {
      _selectedGroupId = widget.groups.first.groupId;
    }
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  List<IdeCharacterProfileGroup> get _filteredGroups {
    final q = _query.trim().toLowerCase();
    if (q.isEmpty) return widget.groups;
    return widget.groups.where((g) {
      return g.displayName.toLowerCase().contains(q) ||
          g.groupId.toLowerCase().contains(q) ||
          g.pack.toLowerCase().contains(q) ||
          g.category.toLowerCase().contains(q) ||
          g.aliases.any((a) => a.toLowerCase().contains(q));
    }).toList();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final filtered = _filteredGroups;
    final selected = widget.groups
            .where((g) => g.groupId == _selectedGroupId)
            .firstOrNull ??
        (filtered.isNotEmpty ? filtered.first : null);

    return Container(
      key: const Key('ide-vis-character-profiles'),
      color: tokens.canvas,
      child: widget.groups.isEmpty
          ? Center(
              child: Text(
                l10n.ideVisEmpty,
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: tokens.inkSecondary,
                ),
              ),
            )
          : LayoutBuilder(
              builder: (BuildContext ctx, BoxConstraints box) {
                final isWide = box.maxWidth >= 700;
                if (!isWide) {
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      Container(
                        height: 42,
                        padding: const EdgeInsets.symmetric(horizontal: 10),
                        decoration: BoxDecoration(
                          color: tokens.surfaceElevated,
                          border: Border(
                            bottom: BorderSide(color: tokens.borderSubtle),
                          ),
                        ),
                        child: Row(
                          children: <Widget>[
                            YggCompactDropdown<String>(
                              key: const Key('ide-char-select-dropdown'),
                              prefixLabel: l10n.ideVisCharSelectPrefix,
                              maxWidth: (box.maxWidth - 24).clamp(160.0, 320.0),
                              value: selected?.groupId ?? '',
                              onSelected: (String id) => setState(() {
                                _selectedGroupId = id;
                                _selectedVersionId = null;
                              }),
                              options: widget.groups
                                  .map(
                                    (g) => YggDropdownOption<String>(
                                      value: g.groupId,
                                      label: g.displayName,
                                      subtitle: l10n.ideVisCharPeriodCount(
                                        g.profiles.length,
                                      ),
                                    ),
                                  )
                                  .toList(),
                            ),
                          ],
                        ),
                      ),
                      Expanded(
                        child: selected == null
                            ? const SizedBox.shrink()
                            : _buildGroupDetail(
                                context,
                                l10n,
                                tokens,
                                selected,
                              ),
                      ),
                    ],
                  );
                }
                return Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    // 左侧角色组搜索列表
                    Container(
                      width: 248,
                      decoration: BoxDecoration(
                        color: tokens.surfaceElevated,
                        border: Border(
                          right: BorderSide(color: tokens.borderSubtle),
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          Padding(
                            padding: const EdgeInsets.all(10),
                            child: SizedBox(
                              height: 30,
                              child: TextField(
                                key: const Key('ide-char-search-input'),
                                controller: _searchCtrl,
                                onChanged: (String v) =>
                                    setState(() => _query = v),
                                style: Theme.of(context).textTheme.labelSmall
                                    ?.copyWith(color: tokens.inkPrimary),
                                decoration: InputDecoration(
                                  isDense: true,
                                  filled: true,
                                  fillColor: tokens.surface,
                                  prefixIcon: Icon(
                                    YggIcons.search,
                                    size: 13.5,
                                    color: tokens.inkTertiary,
                                  ),
                                  prefixIconConstraints: const BoxConstraints(
                                    minWidth: 28,
                                    minHeight: 28,
                                  ),
                                  hintText: l10n.ideVisCharSearchHint,
                                  hintStyle: TextStyle(
                                    fontSize: 11,
                                    color: tokens.inkTertiary,
                                  ),
                                  contentPadding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 6,
                                  ),
                                  border: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(
                                      YggRadii.sm,
                                    ),
                                    borderSide: BorderSide(
                                      color: tokens.borderSubtle,
                                    ),
                                  ),
                                  enabledBorder: OutlineInputBorder(
                                    borderRadius: BorderRadius.circular(
                                      YggRadii.sm,
                                    ),
                                    borderSide: BorderSide(
                                      color: tokens.borderSubtle,
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                          Expanded(
                            child: ListView.builder(
                              padding: const EdgeInsets.fromLTRB(8, 0, 8, 12),
                              itemCount: filtered.length,
                              itemBuilder: (BuildContext ctx, int idx) {
                                final g = filtered[idx];
                                final isSel = selected?.groupId == g.groupId;
                                return InkWell(
                                  key: Key('ide-char-group-${g.groupId}'),
                                  borderRadius: BorderRadius.circular(
                                    YggRadii.sm,
                                  ),
                                  onTap: () => setState(() {
                                    _selectedGroupId = g.groupId;
                                    _selectedVersionId = null;
                                  }),
                                  child: Container(
                                    margin: const EdgeInsets.only(bottom: 4),
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 10,
                                      vertical: 8,
                                    ),
                                    decoration: BoxDecoration(
                                      color: isSel
                                          ? tokens.accentPrimarySoft
                                          : Colors.transparent,
                                      borderRadius: BorderRadius.circular(
                                        YggRadii.sm,
                                      ),
                                      border: Border.all(
                                        color: isSel
                                            ? tokens.borderStrong
                                            : Colors.transparent,
                                      ),
                                    ),
                                    child: Row(
                                      children: <Widget>[
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: <Widget>[
                                              Text(
                                                g.displayName,
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: Theme.of(context)
                                                    .textTheme
                                                    .bodySmall
                                                    ?.copyWith(
                                                      color: tokens.inkPrimary,
                                                      fontWeight: isSel
                                                          ? FontWeight.w700
                                                          : FontWeight.w600,
                                                    ),
                                              ),
                                              if (g.pack.isNotEmpty ||
                                                  g.category.isNotEmpty)
                                                Text(
                                                  <String>[
                                                    g.pack,
                                                    g.category,
                                                  ]
                                                      .where(
                                                        (s) => s.isNotEmpty,
                                                      )
                                                      .join(' · '),
                                                  maxLines: 1,
                                                  overflow:
                                                      TextOverflow.ellipsis,
                                                  style: Theme.of(context)
                                                      .textTheme
                                                      .labelSmall
                                                      ?.copyWith(
                                                        color:
                                                            tokens.inkSecondary,
                                                        fontSize: 10.5,
                                                      ),
                                                ),
                                            ],
                                          ),
                                        ),
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 6,
                                            vertical: 2,
                                          ),
                                          decoration: BoxDecoration(
                                            color: tokens.surface,
                                            borderRadius: BorderRadius.circular(
                                              YggRadii.pill,
                                            ),
                                            border: Border.all(
                                              color: tokens.borderSubtle,
                                            ),
                                          ),
                                          child: Text(
                                            l10n.ideVisCharPeriodCount(
                                              g.profiles.length,
                                            ),
                                            style: Theme.of(context)
                                                .textTheme
                                                .labelSmall
                                                ?.copyWith(
                                                  fontSize: 10,
                                                  color: tokens.inkSecondary,
                                                ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                );
                              },
                            ),
                          ),
                        ],
                      ),
                    ),
                    // 右侧分期档案详情与时间轴
                    Expanded(
                      child: selected == null
                          ? const SizedBox.shrink()
                          : _buildGroupDetail(context, l10n, tokens, selected),
                    ),
                  ],
                );
              },
            ),
    );
  }

  Widget _buildGroupDetail(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    IdeCharacterProfileGroup group,
  ) {
    final visibleProfiles = _selectedVersionId == null
        ? group.profiles
        : group.profiles
            .where(
              (p) => p.versionId.isEmpty || p.versionId == _selectedVersionId,
            )
            .toList();

    return ListView(
      padding: const EdgeInsets.all(20),
      children: <Widget>[
        // 组级标题卡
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
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          group.displayName,
                          style: Theme.of(context).textTheme.titleMedium
                              ?.copyWith(
                                fontWeight: FontWeight.w700,
                                color: tokens.inkPrimary,
                              ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          <String>[
                            group.groupId,
                            if (group.pack.isNotEmpty) group.pack,
                            if (group.category.isNotEmpty) group.category,
                            if (group.initialLocation.isNotEmpty)
                              group.initialLocation,
                          ].join(' · '),
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(color: tokens.inkSecondary),
                        ),
                      ],
                    ),
                  ),
                  if (group.file.isNotEmpty)
                    OutlinedButton.icon(
                      key: const Key('ide-char-open-group-source-btn'),
                      onPressed: () =>
                          widget.onOpenSource(group.file, group.line),
                      icon: const Icon(Icons.code_rounded, size: 15),
                      label: Text(l10n.ideVisOpenSource),
                    ),
                ],
              ),
              if (group.aliases.isNotEmpty) ...<Widget>[
                const SizedBox(height: 10),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: group.aliases
                      .map(
                        (a) => Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 2,
                          ),
                          decoration: BoxDecoration(
                            color: tokens.surfaceSubtle,
                            borderRadius: BorderRadius.circular(YggRadii.pill),
                          ),
                          child: Text(
                            a,
                            style: Theme.of(context).textTheme.labelSmall
                                ?.copyWith(color: tokens.inkSecondary),
                          ),
                        ),
                      )
                      .toList(),
                ),
              ],
              // 版本切换条（≤3 项用紧凑分段条，≥4 项用统一紧凑下拉）
              if (group.versions.isNotEmpty) ...<Widget>[
                const SizedBox(height: 12),
                Text(
                  l10n.ideVisCharVersionsTitle,
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: tokens.inkTertiary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 6),
                if (group.versions.length <= 2)
                  YggSegmentedControl<String?>(
                    compact: true,
                    value: _selectedVersionId,
                    onChanged: (String? v) =>
                        setState(() => _selectedVersionId = v),
                    options: <YggSegmentedOption<String?>>[
                      YggSegmentedOption<String?>(
                        value: null,
                        label: l10n.ideDiagFilterAll,
                      ),
                      for (final v in group.versions)
                        YggSegmentedOption<String?>(
                          value: v.id,
                          label: v.displayName,
                        ),
                    ],
                  )
                else
                  YggCompactDropdown<String?>(
                    value: _selectedVersionId,
                    onSelected: (String? v) =>
                        setState(() => _selectedVersionId = v),
                    options: <YggDropdownOption<String?>>[
                      YggDropdownOption<String?>(
                        value: null,
                        label: l10n.ideDiagFilterAll,
                      ),
                      for (final v in group.versions)
                        YggDropdownOption<String?>(
                          value: v.id,
                          label: v.displayName,
                        ),
                    ],
                  ),
              ],
            ],
          ),
        ),
        // 组级 基本信息 基线卡
        if (group.hasGroupBasicInfo && group.groupBasicSummary.isNotEmpty) ...<
          Widget
        >[
          const SizedBox(height: 14),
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
                Row(
                  children: <Widget>[
                    Text(
                      l10n.ideVisCharGroupBasicTitle,
                      style: Theme.of(context).textTheme.labelMedium?.copyWith(
                        color: tokens.inkPrimary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const Spacer(),
                    if (group.groupBasicInfoFile.isNotEmpty)
                      TextButton.icon(
                        style: TextButton.styleFrom(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 2,
                          ),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        onPressed: () =>
                            widget.onOpenSource(group.groupBasicInfoFile, 1),
                        icon: const Icon(Icons.code_rounded, size: 13),
                        label: Text(
                          l10n.ideVisOpenSource,
                          style: const TextStyle(fontSize: 11),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 12,
                  runSpacing: 8,
                  children: group.groupBasicSummary
                      .take(10)
                      .map(
                        (kv) => SizedBox(
                          width: 280,
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                kv.key,
                                style: Theme.of(context).textTheme.labelSmall
                                    ?.copyWith(color: tokens.inkTertiary),
                              ),
                              Text(
                                kv.value,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: Theme.of(context).textTheme.bodySmall
                                    ?.copyWith(color: tokens.inkPrimary),
                              ),
                            ],
                          ),
                        ),
                      )
                      .toList(),
                ),
              ],
            ),
          ),
        ],
        // 分期时间轴标题
        const SizedBox(height: 18),
        Text(
          '${l10n.ideVisCharTimelineTitle} (${visibleProfiles.length})',
          style: Theme.of(context).textTheme.titleSmall?.copyWith(
            color: tokens.inkPrimary,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 10),
        for (var i = 0; i < visibleProfiles.length; i++)
          _buildPeriodCard(
            context,
            l10n,
            tokens,
            visibleProfiles[i],
            index: i,
            isLast: i == visibleProfiles.length - 1,
          ),
      ],
    );
  }

  Widget _buildPeriodCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    IdeCharacterPeriodProfile period, {
    required int index,
    required bool isLast,
  }) {
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          // 左侧时间轴竖线与节点圆点
          SizedBox(
            width: 28,
            child: Column(
              children: <Widget>[
                Container(
                  width: 12,
                  height: 12,
                  margin: const EdgeInsets.only(top: 14),
                  decoration: BoxDecoration(
                    color: period.isDefault
                        ? tokens.accentPrimary
                        : tokens.inkTertiary,
                    shape: BoxShape.circle,
                  ),
                ),
                if (!isLast)
                  Expanded(
                    child: Container(
                      width: 1.5,
                      color: tokens.borderSubtle,
                      margin: const EdgeInsets.symmetric(vertical: 4),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Container(
              key: Key('ide-char-period-${period.profileId}'),
              margin: const EdgeInsets.only(bottom: 14),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: tokens.surface,
                borderRadius: BorderRadius.circular(YggRadii.md),
                border: Border.all(
                  color: period.isDefault
                      ? tokens.borderStrong
                      : tokens.borderSubtle,
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Row(
                    children: <Widget>[
                      Text(
                        period.profileId,
                        style: Theme.of(context).textTheme.titleSmall?.copyWith(
                          fontWeight: FontWeight.w700,
                          color: tokens.inkPrimary,
                        ),
                      ),
                      const SizedBox(width: 8),
                      if (period.isDefault)
                        _Badge(
                          text: l10n.ideVisCharDefaultBadge,
                          color: tokens.inkPrimary,
                          bg: tokens.surfaceSubtle,
                        ),
                      if (period.isOverride) ...<Widget>[
                        const SizedBox(width: 6),
                        _Badge(
                          text: l10n.ideVisCharOverrideBadge,
                          color: tokens.semanticWarning,
                          bg: tokens.semanticWarningSoft,
                        ),
                      ],
                      const Spacer(),
                      if (period.file.isNotEmpty)
                        TextButton.icon(
                          key: Key('ide-char-period-open-$index'),
                          style: TextButton.styleFrom(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 3,
                            ),
                            minimumSize: Size.zero,
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          ),
                          onPressed: () =>
                              widget.onOpenSource(period.file, period.line),
                          icon: const Icon(Icons.code_rounded, size: 13.5),
                          label: Text(
                            l10n.ideVisOpenSource,
                            style: const TextStyle(fontSize: 11.5),
                          ),
                        ),
                    ],
                  ),
                  if (period.applicableCondition.isNotEmpty) ...<Widget>[
                    const SizedBox(height: 6),
                    Text(
                      '${l10n.ideVisCharConditionLabel}: ${period.applicableCondition}',
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        fontFamily: 'Menlo',
                        fontFamilyFallback: kYggMonoFontFallback,
                        color: tokens.inkSecondary,
                      ),
                    ),
                  ],
                  // 相对前期增量变化
                  const SizedBox(height: 10),
                  Text(
                    l10n.ideVisCharDeltaTitle,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkTertiary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 5),
                  if (period.deltaFromPrevious.isEmpty)
                    Text(
                      l10n.ideVisCharDeltaEmpty,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkTertiary,
                      ),
                    )
                  else
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: period.deltaFromPrevious.take(10).map((d) {
                        final isAdd = d.kind == 'added';
                        final isDel = d.kind == 'removed';
                        final badgeLabel = isAdd
                            ? l10n.ideVisCharDeltaAdded
                            : isDel
                            ? l10n.ideVisCharDeltaRemoved
                            : l10n.ideVisCharDeltaChanged;
                        final color = isAdd
                            ? tokens.semanticSuccess
                            : isDel
                            ? tokens.semanticError
                            : tokens.semanticWarning;
                        final detail = isDel ? d.before : d.after;
                        return Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: color.withValues(alpha: 0.10),
                            borderRadius: BorderRadius.circular(YggRadii.sm),
                            border: Border.all(
                              color: color.withValues(alpha: 0.30),
                            ),
                          ),
                          child: Text(
                            '[$badgeLabel] ${d.field}: ${detail.length > 48 ? '${detail.substring(0, 48)}…' : detail}',
                            style: Theme.of(context).textTheme.labelSmall
                                ?.copyWith(
                                  color: tokens.inkPrimary,
                                  fontSize: 11,
                                ),
                          ),
                        );
                      }).toList(),
                    ),
                  // 能力继承清单
                  if (period.inheritedAbilities.isNotEmpty) ...<Widget>[
                    const SizedBox(height: 10),
                    Text(
                      l10n.ideVisCharAbilitiesTitle,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkTertiary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 5),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: period.inheritedAbilities
                          .map(
                            (ab) => Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 3,
                              ),
                              decoration: BoxDecoration(
                                color: tokens.surfaceSubtle,
                                borderRadius: BorderRadius.circular(
                                  YggRadii.sm,
                                ),
                              ),
                              child: Text(
                                '${ab.dimension}: ${ab.summary}',
                                style: Theme.of(context).textTheme.labelSmall
                                    ?.copyWith(
                                      color: tokens.inkPrimary,
                                      fontSize: 11,
                                    ),
                              ),
                            ),
                          )
                          .toList(),
                    ),
                  ],
                  // 合并后有效档案字段
                  if (period.effectiveBasicSummary.isNotEmpty) ...<Widget>[
                    const SizedBox(height: 10),
                    Text(
                      l10n.ideVisCharEffectiveFieldsTitle,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkTertiary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 5),
                    Wrap(
                      spacing: 12,
                      runSpacing: 6,
                      children: period.effectiveBasicSummary.take(8).map((kv) {
                        return SizedBox(
                          width: 240,
                          child: Text(
                            '${kv.key}: ${kv.value}',
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(
                                  fontSize: 11.5,
                                  color: tokens.inkSecondary,
                                ),
                          ),
                        );
                      }).toList(),
                    ),
                  ],
                  // 角色印象核心锚点
                  if (period.coreIdentity.isNotEmpty) ...<Widget>[
                    const SizedBox(height: 10),
                    Text(
                      l10n.ideVisCharImpressionTitle,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkTertiary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      period.coreIdentity.join(' · '),
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: tokens.inkPrimary,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Badge extends StatelessWidget {
  const _Badge({required this.text, required this.color, required this.bg});

  final String text;
  final Color color;
  final Color bg;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(4),
      ),
      child: Text(
        text,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          fontSize: 10,
          color: color,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}
