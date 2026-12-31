import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/ide_models.dart';
import '../../models/norms_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';

/// 桌面 IDE 左区资源管理器：规范分区文件树、即时路径过滤、诊断小圆点与右键菜单。
class IdeExplorer extends StatefulWidget {
  const IdeExplorer({
    super.key,
    required this.nodes,
    required this.activeFilePath,
    required this.dirtyPaths,
    required this.inspection,
    required this.onOpenFile,
    required this.onCreateEntity,
    required this.onRenameFile,
    required this.onDeleteFile,
    required this.onOpenDiff,
    required this.onRefresh,
    required this.onCollapse,
    this.onImportSources,
    this.onRevealFolder,
    this.revealSourcesRevision = 0,
  });

  final List<IdeFileNode> nodes;
  final String? activeFilePath;
  final Set<String> dirtyPaths;
  final IdeInspectionResult inspection;
  final ValueChanged<String> onOpenFile;
  final VoidCallback onCreateEntity;
  final ValueChanged<String> onRenameFile;
  final ValueChanged<String> onDeleteFile;
  final ValueChanged<String> onOpenDiff;
  final VoidCallback onRefresh;
  final VoidCallback onCollapse;
  final VoidCallback? onImportSources;
  final VoidCallback? onRevealFolder;
  final int revealSourcesRevision;

  @override
  State<IdeExplorer> createState() => _IdeExplorerState();
}

class _IdeExplorerState extends State<IdeExplorer> {
  final TextEditingController _filterCtrl = TextEditingController();
  final Set<String> _expandedDirs = Set<String>.from(
    YggIdeSchema.defaultExpandedDirs,
  );

  @override
  void didUpdateWidget(covariant IdeExplorer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.revealSourcesRevision != oldWidget.revealSourcesRevision) {
      _expandedDirs.add(YggIdeSchema.dirSourceMaterials);
      _expandedDirs.add(YggIdeSchema.dirSourceMaterialsZh);
    }
  }

  @override
  void dispose() {
    _filterCtrl.dispose();
    super.dispose();
  }

  List<IdeFileNode> get _fileNodes =>
      widget.nodes.where((n) => !n.isDir).toList();

  Future<void> _showContextMenu(
    BuildContext context,
    Offset globalPos,
    String filePath,
  ) async {
    final l10n = AppLocalizations.of(context)!;
    final isSourceMaterial = YggIdeSchema.isSourceMaterialPath(filePath);
    final choice = await showMenu<String>(
      context: context,
      position: RelativeRect.fromLTRB(
        globalPos.dx,
        globalPos.dy,
        globalPos.dx + 1,
        globalPos.dy + 1,
      ),
      items: <PopupMenuEntry<String>>[
        if (!isSourceMaterial) ...<PopupMenuEntry<String>>[
          PopupMenuItem<String>(
            value: 'new',
            child: Text(l10n.ideExplorerMenuNewHere),
          ),
          PopupMenuItem<String>(
            value: 'diff',
            child: Text(l10n.ideExplorerMenuDiff),
          ),
          PopupMenuItem<String>(
            value: 'rename',
            child: Text(l10n.ideExplorerMenuRename),
          ),
          const PopupMenuDivider(),
        ],
        PopupMenuItem<String>(
          value: 'delete',
          child: Text(
            l10n.ideExplorerMenuDelete,
            style: TextStyle(color: context.yggTokens.semanticError),
          ),
        ),
      ],
    );
    if (choice == 'new') {
      widget.onCreateEntity();
    } else if (choice == 'diff') {
      widget.onOpenDiff(filePath);
    } else if (choice == 'rename') {
      widget.onRenameFile(filePath);
    } else if (choice == 'delete') {
      widget.onDeleteFile(filePath);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final filter = _filterCtrl.text.trim().toLowerCase();

    final rows = _buildTreeRows(l10n, filter);

    return Container(
      key: const Key('ide-explorer'),
      color: tokens.surfaceSubtle,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          // 标题栏
          Container(
            height: 36,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
            ),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    l10n.ideExplorerTitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelMedium?.copyWith(
                      color: tokens.inkSecondary,
                      fontWeight: FontWeight.w600,
                      letterSpacing: 0.4,
                    ),
                  ),
                ),
                if (widget.onImportSources != null)
                  YggChromeIconButton(
                    key: const Key('ide-explorer-import-sources'),
                    tooltip: l10n.ideActionImportSources,
                    size: 24,
                    iconSize: 14,
                    onPressed: widget.onImportSources,
                    icon: YggIcons.importFile,
                  ),
                if (widget.onRevealFolder != null)
                  YggChromeIconButton(
                    key: const Key('ide-explorer-reveal-folder'),
                    tooltip: l10n.ideActionRevealFolder,
                    size: 24,
                    iconSize: 14,
                    onPressed: widget.onRevealFolder,
                    icon: YggIcons.folderOpen,
                  ),
                YggChromeIconButton(
                  key: const Key('ide-explorer-new-entity'),
                  tooltip: l10n.ideExplorerNewEntityTooltip,
                  size: 24,
                  iconSize: 14.5,
                  onPressed: widget.onCreateEntity,
                  icon: YggIcons.plus,
                ),
                YggChromeIconButton(
                  key: const Key('ide-explorer-refresh'),
                  tooltip: l10n.ideExplorerRefreshTooltip,
                  size: 24,
                  iconSize: 14,
                  onPressed: widget.onRefresh,
                  icon: YggIcons.refresh,
                ),
                YggChromeIconButton(
                  key: const Key('ide-explorer-collapse'),
                  tooltip: l10n.wbToggleLeftSidebar,
                  size: 24,
                  iconSize: 15,
                  onPressed: widget.onCollapse,
                  icon: YggIcons.chevronLeft,
                ),
              ],
            ),
          ),
          // 即时路径过滤框
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 8, 8, 6),
            child: SizedBox(
              height: 28,
              child: TextField(
                key: const Key('ide-explorer-filter'),
                controller: _filterCtrl,
                onChanged: (_) => setState(() {}),
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.inkPrimary,
                  fontSize: 12,
                ),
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
                    minHeight: 24,
                  ),
                  hintText: l10n.ideExplorerFilterHint,
                  hintStyle: TextStyle(fontSize: 11.5, color: tokens.inkTertiary),
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 6,
                  ),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(YggRadii.sm),
                    borderSide: BorderSide(color: tokens.borderSubtle),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(YggRadii.sm),
                    borderSide: BorderSide(color: tokens.borderSubtle),
                  ),
                ),
              ),
            ),
          ),
          Expanded(
            child: rows.isEmpty
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Text(
                        l10n.ideExplorerEmptyFilter,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: tokens.inkTertiary,
                        ),
                      ),
                    ),
                  )
                : ListView.builder(
                    padding: const EdgeInsets.only(bottom: 16),
                    itemCount: rows.length,
                    itemBuilder: (BuildContext context, int idx) {
                      final row = rows[idx];
                      if (row.isSectionHeader) {
                        return Padding(
                          padding: const EdgeInsets.fromLTRB(10, 10, 10, 4),
                          child: Text(
                            row.label,
                            style: Theme.of(context).textTheme.labelSmall
                                ?.copyWith(
                                  color: tokens.inkTertiary,
                                  fontWeight: FontWeight.w700,
                                  fontSize: 10.5,
                                  letterSpacing: 0.6,
                                ),
                          ),
                        );
                      }
                      if (row.isDir) {
                        final expanded = _expandedDirs.contains(row.path);
                        return InkWell(
                          key: Key('ide-tree-dir-${row.path}'),
                          onTap: () {
                            setState(() {
                              if (expanded) {
                                _expandedDirs.remove(row.path);
                              } else {
                                _expandedDirs.add(row.path);
                              }
                            });
                          },
                          child: Padding(
                            padding: EdgeInsets.fromLTRB(
                              8 + row.depth * 14.0,
                              4,
                              8,
                              4,
                            ),
                            child: Row(
                              children: <Widget>[
                                Icon(
                                  expanded
                                      ? YggIcons.chevronDown
                                      : YggIcons.chevronRight,
                                  size: 13,
                                  color: tokens.inkTertiary,
                                ),
                                const SizedBox(width: 3),
                                Icon(
                                  expanded
                                      ? YggIcons.folderOpen
                                      : YggIcons.folder,
                                  size: 13.5,
                                  color: tokens.inkSecondary,
                                ),
                                const SizedBox(width: 6),
                                Expanded(
                                  child: Text(
                                    row.label,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: Theme.of(context)
                                        .textTheme
                                        .bodySmall
                                        ?.copyWith(
                                          color: tokens.inkPrimary,
                                          fontWeight: FontWeight.w500,
                                          fontSize: 12.5,
                                        ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        );
                      }

                      final isSelected = row.path == widget.activeFilePath;
                      final isDirty = widget.dirtyPaths.contains(row.path);
                      final worst = widget.inspection.worstSeverityForFile(
                        row.path,
                      );

                      return GestureDetector(
                        onSecondaryTapDown: (TapDownDetails d) =>
                            _showContextMenu(context, d.globalPosition, row.path),
                        child: InkWell(
                          key: Key('ide-tree-file-${row.path}'),
                          onTap: () => widget.onOpenFile(row.path),
                          child: Container(
                            color: isSelected
                                ? tokens.accentPrimarySoft
                                : Colors.transparent,
                            padding: EdgeInsets.fromLTRB(
                              12 + row.depth * 14.0,
                              4.5,
                              10,
                              4.5,
                            ),
                            child: Row(
                              children: <Widget>[
                                Icon(
                                  YggIdeSchema.isBasemapBitmapPath(row.path)
                                      ? YggIcons.exportPng
                                      : (row.path.endsWith('.yaml') ||
                                                YggIdeSchema.isSvgPath(
                                                  row.path,
                                                ))
                                            ? YggIcons.fileCode
                                            : YggIcons.fileText,
                                  size: 13.5,
                                  color: isSelected
                                      ? tokens.accentPrimary
                                      : tokens.inkSecondary,
                                ),
                                const SizedBox(width: 6),
                                Expanded(
                                  child: Text(
                                    row.label,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: Theme.of(context)
                                        .textTheme
                                        .bodySmall
                                        ?.copyWith(
                                          fontSize: 12.5,
                                          color: isSelected
                                              ? tokens.accentPrimary
                                              : tokens.inkPrimary,
                                          fontWeight: isSelected
                                              ? FontWeight.w600
                                              : FontWeight.w400,
                                        ),
                                  ),
                                ),
                                if (isDirty) ...<Widget>[
                                  const SizedBox(width: 4),
                                  Container(
                                    width: 6,
                                    height: 6,
                                    decoration: BoxDecoration(
                                      color: tokens.semanticWarning,
                                      shape: BoxShape.circle,
                                    ),
                                  ),
                                ],
                                if (worst != null) ...<Widget>[
                                  const SizedBox(width: 4),
                                  Container(
                                    width: 6,
                                    height: 6,
                                    decoration: BoxDecoration(
                                      color: worst == 'error'
                                          ? tokens.semanticError
                                          : worst == 'warning'
                                          ? tokens.semanticWarning
                                          : tokens.semanticInfo,
                                      shape: BoxShape.circle,
                                    ),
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
        ],
      ),
    );
  }

  List<_TreeRow> _buildTreeRows(AppLocalizations l10n, String filter) {
    final files = _fileNodes;
    if (filter.isNotEmpty) {
      return files
          .where((n) => n.path.toLowerCase().contains(filter))
          .map((n) => _TreeRow.file(path: n.path, label: n.path, depth: 0))
          .toList();
    }

    final rows = <_TreeRow>[];

    void addDirTree(String rootPrefix, String sectionLabel) {
      final matching = files
          .where((n) => n.path.startsWith('$rootPrefix/'))
          .toList();
      if (matching.isEmpty) return;
      rows.add(_TreeRow.section(sectionLabel));

      final tree = _DirNode(rootPrefix, rootPrefix);
      for (final file in matching) {
        final parts = file.path.split('/');
        var cur = tree;
        for (var i = 1; i < parts.length - 1; i++) {
          final dirPath = parts.sublist(0, i + 1).join('/');
          cur = cur.dirs.putIfAbsent(
            parts[i],
            () => _DirNode(dirPath, parts[i]),
          );
        }
        cur.files.add(file);
      }

      void emit(_DirNode node, int depth) {
        final dirKeys = node.dirs.keys.toList()..sort();
        for (final k in dirKeys) {
          final child = node.dirs[k]!;
          rows.add(_TreeRow.dir(path: child.path, label: child.name, depth: depth));
          if (_expandedDirs.contains(child.path)) {
            emit(child, depth + 1);
          }
        }
        final sortedFiles = List<IdeFileNode>.from(node.files)
          ..sort((a, b) => a.name.compareTo(b.name));
        for (final f in sortedFiles) {
          rows.add(_TreeRow.file(path: f.path, label: f.name, depth: depth));
        }
      }

      emit(tree, 0);
    }

    void addBilingualDirTree(
      String enPrefix,
      String zhPrefix,
      String sectionLabel,
    ) {
      final hasEn = files.any((n) => n.path.startsWith('$enPrefix/'));
      final hasZh = files.any((n) => n.path.startsWith('$zhPrefix/'));
      if (hasEn) {
        addDirTree(enPrefix, sectionLabel);
      } else if (hasZh) {
        addDirTree(zhPrefix, sectionLabel);
      }
    }

    addBilingualDirTree(
      YggIdeSchema.dirWorldbook,
      YggIdeSchema.dirWorldbookZh,
      l10n.ideExplorerSectionWorldbook,
    );

    final topSingles = files
        .where((n) => YggIdeSchema.isTopConfigFile(n.path))
        .toList();
    if (topSingles.isNotEmpty) {
      rows.add(_TreeRow.section(l10n.ideExplorerSectionFace));
      for (final f in topSingles) {
        rows.add(_TreeRow.file(path: f.path, label: f.name, depth: 0));
      }
    }

    addBilingualDirTree(
      YggIdeSchema.dirAppearance,
      YggIdeSchema.dirAppearanceZh,
      l10n.ideExplorerSectionAppearance,
    );
    addBilingualDirTree(
      YggIdeSchema.dirMaps,
      YggIdeSchema.dirMapsZh,
      l10n.ideExplorerSectionMaps,
    );
    addBilingualDirTree(
      kNormsDirNameEn,
      kNormsDirName,
      l10n.ideExplorerSectionNorms,
    );
    addBilingualDirTree(
      YggIdeSchema.dirNovel,
      YggIdeSchema.dirNovelZh,
      l10n.ideExplorerSectionNovel,
    );
    addBilingualDirTree(
      YggIdeSchema.dirAuthorNotes,
      YggIdeSchema.dirAuthorNotesZh,
      l10n.ideExplorerSectionAuthorNotes,
    );
    addBilingualDirTree(
      YggIdeSchema.dirSourceMaterials,
      YggIdeSchema.dirSourceMaterialsZh,
      l10n.ideExplorerSectionSourceMaterials,
    );

    return rows;
  }
}

class _DirNode {
  _DirNode(this.path, this.name);

  final String path;
  final String name;
  final Map<String, _DirNode> dirs = <String, _DirNode>{};
  final List<IdeFileNode> files = <IdeFileNode>[];
}

class _TreeRow {
  const _TreeRow._({
    required this.path,
    required this.label,
    required this.depth,
    required this.isDir,
    required this.isSectionHeader,
  });

  factory _TreeRow.section(String label) => _TreeRow._(
    path: '',
    label: label,
    depth: 0,
    isDir: false,
    isSectionHeader: true,
  );

  factory _TreeRow.dir({
    required String path,
    required String label,
    required int depth,
  }) => _TreeRow._(
    path: path,
    label: label,
    depth: depth,
    isDir: true,
    isSectionHeader: false,
  );

  factory _TreeRow.file({
    required String path,
    required String label,
    required int depth,
  }) => _TreeRow._(
    path: path,
    label: label,
    depth: depth,
    isDir: false,
    isSectionHeader: false,
  );

  final String path;
  final String label;
  final int depth;
  final bool isDir;
  final bool isSectionHeader;
}
