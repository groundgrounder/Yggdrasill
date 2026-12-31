import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../../../bridge/ygg_bridge.dart';
import '../../../l10n/app_localizations.dart';
import '../../../models/ide_models.dart';
import '../../../models/ide_visual_models.dart';
import '../../../theme/ygg_controls.dart';
import '../../../theme/ygg_icons.dart';
import '../../../theme/ygg_tokens.dart';
import '../../../theme/ygg_widgets.dart';
import 'ide_world_map_basemap_dialog.dart';
import 'ide_world_map_layout.dart';
import 'ide_world_map_painter.dart';
import 'ide_world_map_svg.dart';

/// 桌面工作台第 6 世界视图「地图」：
/// - 逐层下钻、独立空间切换与面包屑回退
/// - 多 z 轴自动显现楼层切换条
/// - 暖纸/深炭点阵画布、通道线型、跨层出口锚点、动态物理比例尺与指北针
/// - 无坐标旧世界书确定性自动排布 + 「编辑位置」所见即所得拖拽保存与预设初始化弹窗
/// - 深层人物与事件向上聚合 + 底部紧凑纪年时间滑块
/// - 两点测距工具（直线 vs 通道最短路与各速率耗时对比）
/// - 写作章节地点与扮演行动联动（预留 `visitedLocations` 迷雾接口）
class IdeWorldMapView extends StatefulWidget {
  const IdeWorldMapView({
    super.key,
    required this.worldMap,
    required this.gateway,
    required this.filesProvider,
    required this.onOpenSource,
    this.onSaveSpatialFiles,
    this.workspaceRootPath,
    this.workspaceNodes = const <IdeFileNode>[],
    this.basemapAssetRevision = 0,
    this.onWorkspaceAssetsChanged,
    this.onRequestAgentDrawBasemap,
    this.pickBasemapFileOverride,
    this.activeNovelLocationId,
    this.activeNovelTime,
    this.hasActiveNovelChapter = false,
    this.onSetNovelChapterLocation,
    this.activePlayLocationId,
    this.activePlayPresentIds = const <String>[],
    this.visitedLocations,
    this.onPlayTravelTo,
    this.initialSpaceId,
    this.initialParentId,
    this.initialSelectedNodeId,
    this.initialFloorFilter,
    this.initialEditMode = false,
    this.initialMeasureMode = false,
    this.initialMeasureFromId,
    this.initialMeasureToId,
    this.initialShowDetails = true,
  });

  final IdeWorldMapModel worldMap;
  final YggEngineGateway gateway;
  final Map<String, String> Function() filesProvider;
  final void Function(String file, int line) onOpenSource;
  final Future<void> Function(Map<String, String> updatedFiles)?
  onSaveSpatialFiles;

  // 底图资产与助手协作联动
  final String? workspaceRootPath;
  final List<IdeFileNode> workspaceNodes;
  final int basemapAssetRevision;
  final Future<void> Function()? onWorkspaceAssetsChanged;
  final ValueChanged<String>? onRequestAgentDrawBasemap;
  @visibleForTesting
  final Future<String?> Function()? pickBasemapFileOverride;

  // 写作联动
  final String? activeNovelLocationId;
  final String? activeNovelTime;
  final bool hasActiveNovelChapter;
  final Future<bool> Function(String locationId)? onSetNovelChapterLocation;

  // 扮演联动（预留 visitedLocations 迷雾接口；null 表示全知可见）
  final String? activePlayLocationId;
  final List<String> activePlayPresentIds;
  final Set<String>? visitedLocations;
  final void Function(String locationId, String commandText)? onPlayTravelTo;

  // 可选初始定位与交互态
  @visibleForTesting
  final String? initialSpaceId;
  @visibleForTesting
  final String? initialParentId;
  @visibleForTesting
  final String? initialSelectedNodeId;
  @visibleForTesting
  final double? initialFloorFilter;
  @visibleForTesting
  final bool initialEditMode;
  @visibleForTesting
  final bool initialMeasureMode;
  @visibleForTesting
  final String? initialMeasureFromId;
  @visibleForTesting
  final String? initialMeasureToId;
  @visibleForTesting
  final bool initialShowDetails;

  @override
  State<IdeWorldMapView> createState() => _IdeWorldMapViewState();
}

class _IdeWorldMapViewState extends State<IdeWorldMapView> {
  final TransformationController _transformCtrl = TransformationController();

  late String _activeSpaceId;
  String? _currentParentId;
  String? _selectedNodeId;
  String? _hoveredNodeId;
  double? _selectedZLevel;
  late bool _editMode;
  late bool _measureMode;
  late bool _showDetails;

  // 纪年时间滑块状态
  bool _timelineFilterEnabled = false;
  int _timelineIndex = 0;

  // 两点测距状态
  String? _measureFromId;
  String? _measureToId;
  bool _measureLoading = false;
  IdeSpatialDistanceResultModel? _measureResult;
  String? _measureError;
  int _measureReqSeq = 0;

  // 焦点地点切片缓存
  IdeLocationSliceResultModel? _sliceResult;
  bool _sliceLoading = false;
  int _sliceReqSeq = 0;

  // 拖拽编辑状态与本层坐标系锁定
  String? _draggingNodeId;
  Offset? _dragWorldPos;
  bool _savingCoord = false;
  String? _lockedLayerKey;
  WorldMapLayerLayout? _lockedLayout;
  Map<String, Offset> _frozenUnpositionedCoords = <String, Offset>{};
  final Map<String, _OptimisticCoord> _optimisticOffsets =
      <String, _OptimisticCoord>{};

  // 编辑态三维坐标输入框状态
  final TextEditingController _coordXCtrl = TextEditingController();
  final TextEditingController _coordYCtrl = TextEditingController();
  final TextEditingController _coordZCtrl = TextEditingController();
  String? _coordEditorError;

  // 底图渲染、显隐与缓存状态
  final GlobalKey _basemapBtnKey = GlobalKey();
  bool _showBasemap = true;
  double _basemapOpacity = 0.92;
  String? _loadedBasemapKey;
  SvgDocument? _loadedBasemapSvg;
  ui.Image? _loadedBasemapBitmap;
  _BasemapLoadFailure? _basemapFailure;
  bool _basemapFailureDismissed = false;
  int _basemapLoadSeq = 0;

  // 缩放与双击检测状态
  double _currentScale = 0.85;
  double _fitScale = 0.65;
  bool _needsFit = true;
  Size _lastViewport = Size.zero;
  String? _lastTapNodeId;
  DateTime? _lastTapAt;

  // 视图层轻量计算缓存（在缩放、悬停、选中、拖拽预览与底图透明度变更时直接 O(1) 复用）
  IdeWorldMapModel? _cachedLayerWorldMap;
  String? _cachedLayerSpaceId;
  String? _cachedLayerParentId;
  List<IdeWorldMapNode>? _cachedLayerNodes;

  IdeWorldMapModel? _cachedAggWorldMap;
  String? _cachedAggLayerKey;
  int? _cachedAggTimeOrder;
  Map<String, WorldMapNodeAggregation>? _cachedAggregations;

  IdeWorldMapModel? _cachedEdgeWorldMap;
  String? _cachedEdgeLayerKey;
  WorldMapLayerLayout? _cachedEdgeLayout;
  ({List<IdeWorldMapEdge> inLayerEdges, List<WorldMapExitAnchor> exitAnchors})?
  _cachedEdgeData;

  static const double _minScale = 0.20;
  static const double _maxScale = 8.0;

  String get _currentLayerKey =>
      '$_activeSpaceId::${_currentParentId ?? "__root__"}';

  @override
  void initState() {
    super.initState();
    _activeSpaceId = _resolveInitialSpaceId();
    _currentParentId = widget.initialParentId;
    if (_currentParentId == null &&
        _activeSpaceId != YggIdeSchema.spaceWorldId) {
      final spaceNode = widget.worldMap.nodeById(_activeSpaceId);
      if (spaceNode != null && _sameSpaceChildrenOf(spaceNode).isNotEmpty) {
        _currentParentId = spaceNode.id;
      }
    }
    _selectedNodeId = widget.initialSelectedNodeId;
    if (_selectedNodeId == null ||
        widget.worldMap.nodeById(_selectedNodeId) == null) {
      final initialLayer = _currentLayerNodes();
      if (initialLayer.isNotEmpty) {
        _selectedNodeId = initialLayer.first.id;
      }
    }
    _selectedZLevel = widget.initialFloorFilter;
    _editMode = widget.initialEditMode;
    _measureMode = widget.initialMeasureMode;
    _showDetails = widget.initialShowDetails;
    _measureFromId = widget.initialMeasureFromId;
    _measureToId = widget.initialMeasureToId;
    if (widget.worldMap.timelinePoints.isNotEmpty) {
      _timelineIndex = widget.worldMap.timelinePoints.length - 1;
    }
    _syncLockedLayout(compensateTransform: false);
    _syncCoordInputsFromSelection();
    _syncBasemapAsset(notify: false);
    _transformCtrl.addListener(_onTransformChanged);

    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _ensureValidSelection();
      if (_selectedNodeId != null) {
        unawaited(_loadLocationSlice(_selectedNodeId!));
      }
      if (_measureMode && _measureFromId != null && _measureToId != null) {
        unawaited(_runMeasureQuery(_measureFromId!, _measureToId!));
      }
    });
  }

  @override
  void didUpdateWidget(covariant IdeWorldMapView oldWidget) {
    super.didUpdateWidget(oldWidget);
    final oldBasemap = _activeBasemapFor(
      oldWidget.worldMap,
      _activeSpaceId,
      _currentParentId,
    );
    var shouldReloadBasemap =
        oldWidget.basemapAssetRevision != widget.basemapAssetRevision ||
        oldWidget.workspaceRootPath != widget.workspaceRootPath;

    if (oldWidget.worldMap != widget.worldMap) {
      final oldSelectedId = _selectedNodeId;
      final oldSelectedNode = oldWidget.worldMap.nodeById(oldSelectedId);
      final oldLayerIds = _layerNodesFor(
        oldWidget.worldMap,
        _activeSpaceId,
        _currentParentId,
      ).map((n) => n.id).toSet();

      final spaceValid = widget.worldMap.spaces.any(
        (s) => s.id == _activeSpaceId,
      );
      final parentValid =
          _currentParentId == null ||
          widget.worldMap.nodeById(_currentParentId) != null;

      var isSameLayerUpdate = false;
      if (spaceValid && parentValid && oldLayerIds.isNotEmpty) {
        final newLayerIds = _layerNodesFor(
          widget.worldMap,
          _activeSpaceId,
          _currentParentId,
        ).map((n) => n.id).toSet();
        isSameLayerUpdate =
            newLayerIds.isNotEmpty &&
            oldLayerIds.intersection(newLayerIds).isNotEmpty;
      }

      if (!spaceValid) {
        _activeSpaceId = _resolveInitialSpaceId();
        _currentParentId = null;
      }
      if (_currentParentId != null &&
          widget.worldMap.nodeById(_currentParentId) == null) {
        _currentParentId = null;
      }

      final newBasemap = _activeBasemapFor(
        widget.worldMap,
        _activeSpaceId,
        _currentParentId,
      );
      final basemapBoundsChanged = !_sameBasemapBounds(oldBasemap, newBasemap);
      if (oldBasemap?.file != newBasemap?.file ||
          oldBasemap?.valid != newBasemap?.valid ||
          oldBasemap?.error != newBasemap?.error ||
          basemapBoundsChanged) {
        shouldReloadBasemap = true;
      }

      if (isSameLayerUpdate && !basemapBoundsChanged) {
        _reconcileOptimisticOffsets();
      } else {
        _clearLayerLock(clearOptimistic: !isSameLayerUpdate);
        if (!isSameLayerUpdate) {
          _selectedZLevel = null;
        }
        _needsFit = true;
      }

      if (widget.worldMap.timelinePoints.isEmpty) {
        _timelineFilterEnabled = false;
        _timelineIndex = 0;
      } else if (_timelineIndex >= widget.worldMap.timelinePoints.length) {
        _timelineIndex = widget.worldMap.timelinePoints.length - 1;
      }

      _syncLockedLayout(
        compensateTransform: isSameLayerUpdate && !basemapBoundsChanged,
        mutateTransformInPlace: true,
      );
      _ensureValidSelection(notify: false);

      final newSelectedNode = widget.worldMap.nodeById(_selectedNodeId);
      final selectedCoordChanged =
          oldSelectedId != _selectedNodeId ||
          oldSelectedNode?.positioned != newSelectedNode?.positioned ||
          !_listDoubleNear(oldSelectedNode?.offset, newSelectedNode?.offset) ||
          oldSelectedNode?.rawCoord?.toString() !=
              newSelectedNode?.rawCoord?.toString() ||
          oldWidget.worldMap.spatial?.baseUnit !=
              widget.worldMap.spatial?.baseUnit;
      if (selectedCoordChanged) {
        _syncCoordInputsFromSelection();
      }

      if (_selectedNodeId != null) {
        unawaited(_loadLocationSlice(_selectedNodeId!));
      }
    }

    if (shouldReloadBasemap) {
      _syncBasemapAsset(notify: false, force: true);
    } else {
      // 同步检查内联 SVG 文本内容是否被编辑器或外部更新
      _syncBasemapAsset(notify: false, force: false);
    }
  }

  @override
  void dispose() {
    _basemapLoadSeq++;
    _loadedBasemapBitmap?.dispose();
    _loadedBasemapBitmap = null;
    _coordXCtrl.dispose();
    _coordYCtrl.dispose();
    _coordZCtrl.dispose();
    _transformCtrl.removeListener(_onTransformChanged);
    _transformCtrl.dispose();
    super.dispose();
  }

  String _resolveInitialSpaceId() {
    if (widget.initialSpaceId != null &&
        widget.worldMap.spaces.any((s) => s.id == widget.initialSpaceId)) {
      return widget.initialSpaceId!;
    }
    for (final s in widget.worldMap.spaces) {
      if (s.id == YggIdeSchema.spaceWorldId && s.rootNodeIds.isNotEmpty) {
        return s.id;
      }
    }
    if (widget.worldMap.spaces.isNotEmpty) {
      return widget.worldMap.spaces.first.id;
    }
    return YggIdeSchema.spaceWorldId;
  }

  List<IdeWorldMapNode> _sameSpaceChildrenOf(
    IdeWorldMapNode parent, [
    IdeWorldMapModel? mapOverride,
  ]) {
    final wm = mapOverride ?? widget.worldMap;
    return wm.nodes
        .where((n) => n.parentId == parent.id && n.spaceId == parent.spaceId)
        .toList();
  }

  List<IdeWorldMapNode> _layerNodesFor(
    IdeWorldMapModel wm,
    String spaceId,
    String? parentId,
  ) {
    if (wm.nodes.isEmpty) return const <IdeWorldMapNode>[];

    if (parentId != null) {
      final children = wm.nodes
          .where((n) => n.parentId == parentId && n.spaceId == spaceId)
          .toList();
      if (children.isNotEmpty) return children;
    }

    if (spaceId == YggIdeSchema.spaceWorldId) {
      final roots = wm.nodes
          .where(
            (n) => n.spaceId == YggIdeSchema.spaceWorldId && n.parentId == null,
          )
          .toList();
      if (roots.isNotEmpty) return roots;
      return wm.nodes.where((n) => n.parentId == null).toList();
    }

    final spaceNode = wm.nodeById(spaceId);
    if (spaceNode != null) {
      final inner = _sameSpaceChildrenOf(spaceNode, wm);
      if (inner.isNotEmpty) return inner;
      return <IdeWorldMapNode>[spaceNode];
    }
    return wm.nodes.where((n) => n.spaceId == spaceId).toList();
  }

  List<IdeWorldMapNode> _currentLayerNodes() {
    final wm = widget.worldMap;
    final spaceId = _activeSpaceId;
    final parentId = _currentParentId;
    if (identical(_cachedLayerWorldMap, wm) &&
        _cachedLayerSpaceId == spaceId &&
        _cachedLayerParentId == parentId &&
        _cachedLayerNodes != null) {
      return _cachedLayerNodes!;
    }
    final nodes = _layerNodesFor(wm, spaceId, parentId);
    _cachedLayerWorldMap = wm;
    _cachedLayerSpaceId = spaceId;
    _cachedLayerParentId = parentId;
    _cachedLayerNodes = nodes;
    return nodes;
  }

  Map<String, WorldMapNodeAggregation> _getOrComputeAggregations({
    required IdeWorldMapModel worldMap,
    required List<IdeWorldMapNode> layerNodes,
    required String layerKey,
    required int? activeTimeOrder,
  }) {
    if (identical(_cachedAggWorldMap, worldMap) &&
        _cachedAggLayerKey == layerKey &&
        _cachedAggTimeOrder == activeTimeOrder &&
        _cachedAggregations != null) {
      return _cachedAggregations!;
    }
    final result = computeWorldMapAggregations(
      worldMap: worldMap,
      visibleNodes: layerNodes,
      activeTimeOrder: activeTimeOrder,
    );
    _cachedAggWorldMap = worldMap;
    _cachedAggLayerKey = layerKey;
    _cachedAggTimeOrder = activeTimeOrder;
    _cachedAggregations = result;
    return result;
  }

  ({List<IdeWorldMapEdge> inLayerEdges, List<WorldMapExitAnchor> exitAnchors})
  _getOrComputeLayerEdgesAndExits({
    required IdeWorldMapModel worldMap,
    required List<IdeWorldMapNode> layerNodes,
    required String layerKey,
    required WorldMapLayerLayout layout,
    required String currentSpaceId,
  }) {
    if (identical(_cachedEdgeWorldMap, worldMap) &&
        _cachedEdgeLayerKey == layerKey &&
        identical(_cachedEdgeLayout, layout) &&
        _cachedEdgeData != null) {
      return _cachedEdgeData!;
    }
    final result = computeLayerEdgesAndExits(
      worldMap: worldMap,
      visibleNodes: layerNodes,
      layout: layout,
      currentSpaceId: currentSpaceId,
    );
    _cachedEdgeWorldMap = worldMap;
    _cachedEdgeLayerKey = layerKey;
    _cachedEdgeLayout = layout;
    _cachedEdgeData = result;
    return result;
  }

  bool get _allCurrentLayerNodesUnpositioned => _currentLayerNodes().every(
    (node) => !node.positioned && !_optimisticOffsets.containsKey(node.id),
  );

  void _clearLayerLock({bool clearOptimistic = true}) {
    _lockedLayerKey = null;
    _lockedLayout = null;
    _frozenUnpositionedCoords = <String, Offset>{};
    _cachedLayerNodes = null;
    _cachedAggregations = null;
    _cachedEdgeData = null;
    if (clearOptimistic) {
      _optimisticOffsets.clear();
    }
  }

  static bool _listDoubleNear(
    List<double>? a,
    List<double>? b, {
    double tol = 1e-6,
  }) {
    if (a == null && b == null) return true;
    if (a == null || b == null) return false;
    final ax = a.isNotEmpty ? a[0] : 0.0;
    final ay = a.length >= 2 ? a[1] : 0.0;
    final az = a.length >= 3 ? a[2] : 0.0;
    final bx = b.isNotEmpty ? b[0] : 0.0;
    final by = b.length >= 2 ? b[1] : 0.0;
    final bz = b.length >= 3 ? b[2] : 0.0;
    return (ax - bx).abs() <= tol &&
        (ay - by).abs() <= tol &&
        (az - bz).abs() <= tol;
  }

  void _reconcileOptimisticOffsets() {
    for (final entry in _optimisticOffsets.entries.toList()) {
      final nodeId = entry.key;
      final opt = entry.value;
      final updated = widget.worldMap.nodeById(nodeId);
      if (updated == null) {
        _optimisticOffsets.remove(nodeId);
        continue;
      }
      if (updated.positioned && updated.offset != null) {
        final matchesOpt = _listDoubleNear(
          updated.offset,
          opt.offset,
          tol: 1e-2,
        );
        final changedFromPreSave =
            !opt.preSavePositioned ||
            opt.preSaveOffset == null ||
            !_listDoubleNear(updated.offset, opt.preSaveOffset, tol: 1e-6);
        if (matchesOpt || changedFromPreSave || opt.saveCompleted) {
          _optimisticOffsets.remove(nodeId);
          _frozenUnpositionedCoords.remove(nodeId);
        }
      }
    }
  }

  IdeWorldMapBasemapModel? _activeBasemapFor(
    IdeWorldMapModel wm,
    String spaceId,
    String? parentId,
  ) {
    if (parentId != null) {
      return wm.nodeById(parentId)?.basemap;
    }
    if (spaceId == YggIdeSchema.spaceWorldId) {
      return wm.rootBasemap;
    }
    return wm.nodeById(spaceId)?.basemap;
  }

  IdeWorldMapBasemapModel? get _currentActiveBasemap =>
      _activeBasemapFor(widget.worldMap, _activeSpaceId, _currentParentId);

  String? get _currentBasemapLocationId {
    if (_currentParentId != null) return _currentParentId;
    if (_activeSpaceId != YggIdeSchema.spaceWorldId) return _activeSpaceId;
    return null;
  }

  static bool _sameBasemapBounds(
    IdeWorldMapBasemapModel? a,
    IdeWorldMapBasemapModel? b,
  ) {
    final av = a != null && a.valid && a.boundsBase?.length == 4;
    final bv = b != null && b.valid && b.boundsBase?.length == 4;
    if (av != bv) return false;
    if (!av && !bv) return true;
    final ab = a!.boundsBase!;
    final bb = b!.boundsBase!;
    for (var i = 0; i < 4; i++) {
      if ((ab[i] - bb[i]).abs() > 1e-6) return false;
    }
    return true;
  }

  void _clearLoadedBasemapState({bool resetDismissed = false}) {
    _basemapLoadSeq++;
    _loadedBasemapKey = null;
    _loadedBasemapSvg = null;
    _loadedBasemapBitmap?.dispose();
    _loadedBasemapBitmap = null;
    _basemapFailure = null;
    if (resetDismissed) {
      _basemapFailureDismissed = false;
    }
  }

  void _syncBasemapAsset({required bool notify, bool force = false}) {
    final basemap = _currentActiveBasemap;
    if (basemap == null) {
      final hadSomething =
          _loadedBasemapKey != null ||
          _loadedBasemapSvg != null ||
          _loadedBasemapBitmap != null ||
          _basemapFailure != null;
      _clearLoadedBasemapState(resetDismissed: true);
      if (notify && hadSomething && mounted) setState(() {});
      return;
    }

    if (!basemap.valid) {
      final key = 'invalid::${basemap.file}::${basemap.error ?? ""}';
      if (!force && _loadedBasemapKey == key) return;
      _clearLoadedBasemapState(resetDismissed: true);
      _loadedBasemapKey = key;
      _basemapFailure = _BasemapLoadFailure(
        file: basemap.file,
        kind: _BasemapFailureKind.invalidYaml,
        detail: basemap.error,
      );
      if (notify && mounted) setState(() {});
      return;
    }

    final mapsDir = YggIdeSchema.activeMapsDirForWrite(
      widget.filesProvider().keys.followedBy(
        widget.workspaceNodes.map((n) => n.path),
      ),
    );
    final projectPath = YggIdeSchema.mapRelToProjectPath(
      basemap.file,
      mapsDir: mapsDir,
    );
    if (YggIdeSchema.isSvgPath(basemap.file)) {
      final inlineSvg = widget.filesProvider()[projectPath];
      if (inlineSvg != null) {
        final key =
            'svg::$projectPath::${widget.basemapAssetRevision}::${inlineSvg.length}::${inlineSvg.hashCode}';
        if (!force && _loadedBasemapKey == key) return;
        _clearLoadedBasemapState(resetDismissed: true);
        _loadedBasemapKey = key;
        final parsed = SvgEngine.parse(inlineSvg);
        if (parsed.ok && parsed.document != null) {
          _loadedBasemapSvg = parsed.document;
        } else {
          _basemapFailure = _BasemapLoadFailure(
            file: basemap.file,
            kind: _BasemapFailureKind.unsafeSvg,
          );
        }
        if (notify && mounted) setState(() {});
        return;
      }

      final key = 'svg-disk::$projectPath::${widget.basemapAssetRevision}';
      if (!force && _loadedBasemapKey == key) return;
      final hadLoaded =
          _loadedBasemapSvg != null || _loadedBasemapBitmap != null;
      _clearLoadedBasemapState(resetDismissed: true);
      _loadedBasemapKey = key;
      final rootPath = widget.workspaceRootPath;
      if (rootPath == null || rootPath.isEmpty) {
        _basemapFailure = _BasemapLoadFailure(
          file: basemap.file,
          kind: _BasemapFailureKind.missing,
        );
        if (notify && mounted) setState(() {});
        return;
      }
      if (notify && hadLoaded && mounted) setState(() {});
      final seq = ++_basemapLoadSeq;
      unawaited(
        _loadBasemapFromDiskAsync(
          seq: seq,
          rootPath: rootPath,
          projectPath: projectPath,
          mapFile: basemap.file,
          isSvg: true,
        ),
      );
      return;
    }

    if (YggIdeSchema.isBasemapBitmapPath(basemap.file)) {
      final key = 'bmp::$projectPath::${widget.basemapAssetRevision}';
      if (!force && _loadedBasemapKey == key) return;
      final hadLoaded =
          _loadedBasemapSvg != null || _loadedBasemapBitmap != null;
      _clearLoadedBasemapState(resetDismissed: true);
      _loadedBasemapKey = key;
      final rootPath = widget.workspaceRootPath;
      if (rootPath == null || rootPath.isEmpty) {
        _basemapFailure = _BasemapLoadFailure(
          file: basemap.file,
          kind: _BasemapFailureKind.missing,
        );
        if (notify && mounted) setState(() {});
        return;
      }
      if (notify && hadLoaded && mounted) setState(() {});
      final seq = ++_basemapLoadSeq;
      unawaited(
        _loadBasemapFromDiskAsync(
          seq: seq,
          rootPath: rootPath,
          projectPath: projectPath,
          mapFile: basemap.file,
          isSvg: false,
        ),
      );
      return;
    }

    final key = 'unsupported::$projectPath';
    if (!force && _loadedBasemapKey == key) return;
    _clearLoadedBasemapState(resetDismissed: true);
    _loadedBasemapKey = key;
    _basemapFailure = _BasemapLoadFailure(
      file: basemap.file,
      kind: _BasemapFailureKind.decodeFailed,
    );
    if (notify && mounted) setState(() {});
  }

  Future<void> _loadBasemapFromDiskAsync({
    required int seq,
    required String rootPath,
    required String projectPath,
    required String mapFile,
    required bool isSvg,
  }) async {
    try {
      final bytes = await widget.gateway.workspaceReadBinaryFile(
        rootPath: rootPath,
        relPath: projectPath,
      );
      if (!mounted || seq != _basemapLoadSeq) return;
      if (isSvg) {
        final source = utf8.decode(bytes);
        final parsed = SvgEngine.parse(source);
        if (!mounted || seq != _basemapLoadSeq) return;
        setState(() {
          if (parsed.ok && parsed.document != null) {
            _loadedBasemapSvg = parsed.document;
            _basemapFailure = null;
          } else {
            _loadedBasemapSvg = null;
            _basemapFailure = _BasemapLoadFailure(
              file: mapFile,
              kind: _BasemapFailureKind.unsafeSvg,
            );
          }
        });
        return;
      }

      ui.Codec? codec;
      try {
        codec = await ui.instantiateImageCodec(Uint8List.fromList(bytes));
        final frame = await codec.getNextFrame();
        if (!mounted || seq != _basemapLoadSeq) {
          frame.image.dispose();
          return;
        }
        setState(() {
          _loadedBasemapBitmap?.dispose();
          _loadedBasemapBitmap = frame.image;
          _basemapFailure = null;
        });
      } catch (_) {
        if (!mounted || seq != _basemapLoadSeq) return;
        setState(() {
          _loadedBasemapBitmap?.dispose();
          _loadedBasemapBitmap = null;
          _basemapFailure = _BasemapLoadFailure(
            file: mapFile,
            kind: _BasemapFailureKind.decodeFailed,
          );
        });
      } finally {
        codec?.dispose();
      }
    } catch (_) {
      if (!mounted || seq != _basemapLoadSeq) return;
      setState(() {
        _loadedBasemapSvg = null;
        _loadedBasemapBitmap?.dispose();
        _loadedBasemapBitmap = null;
        _basemapFailure = _BasemapLoadFailure(
          file: mapFile,
          kind: _BasemapFailureKind.missing,
        );
      });
    }
  }

  Future<({SvgDocument? svg, ui.Image? bitmap, bool ownedBitmap})?>
  _loadPreviewAssetForFile(String mapFile) async {
    final active = _currentActiveBasemap;
    if (active != null && active.file == mapFile) {
      if (_loadedBasemapSvg != null || _loadedBasemapBitmap != null) {
        return (
          svg: _loadedBasemapSvg,
          bitmap: _loadedBasemapBitmap?.clone(),
          ownedBitmap: true,
        );
      }
    }

    final mapsDir = YggIdeSchema.activeMapsDirForWrite(
      widget.filesProvider().keys.followedBy(
        widget.workspaceNodes.map((n) => n.path),
      ),
    );
    final projectPath = YggIdeSchema.mapRelToProjectPath(
      mapFile,
      mapsDir: mapsDir,
    );
    if (YggIdeSchema.isSvgPath(mapFile)) {
      var source = widget.filesProvider()[projectPath];
      if (source == null &&
          widget.workspaceRootPath != null &&
          widget.workspaceRootPath!.isNotEmpty) {
        final bytes = await widget.gateway.workspaceReadBinaryFile(
          rootPath: widget.workspaceRootPath!,
          relPath: projectPath,
        );
        source = utf8.decode(bytes);
      }
      if (source == null) return null;
      final parsed = SvgEngine.parse(source);
      if (!parsed.ok || parsed.document == null) return null;
      return (svg: parsed.document, bitmap: null, ownedBitmap: false);
    }

    if (YggIdeSchema.isBasemapBitmapPath(mapFile)) {
      final rootPath = widget.workspaceRootPath;
      if (rootPath == null || rootPath.isEmpty) return null;
      final bytes = await widget.gateway.workspaceReadBinaryFile(
        rootPath: rootPath,
        relPath: projectPath,
      );
      final codec = await ui.instantiateImageCodec(Uint8List.fromList(bytes));
      try {
        final frame = await codec.getNextFrame();
        return (svg: null, bitmap: frame.image, ownedBitmap: true);
      } finally {
        codec.dispose();
      }
    }
    return null;
  }

  List<String> _collectAvailableMapFiles() {
    final set = <String>{};
    for (final node in widget.workspaceNodes) {
      if (!node.isDir &&
          YggIdeSchema.isMapDirPath(node.path) &&
          YggIdeSchema.isBasemapAssetPath(node.path)) {
        set.add(YggIdeSchema.projectPathToMapRel(node.path));
      }
    }
    for (final path in widget.filesProvider().keys) {
      if (YggIdeSchema.isMapDirPath(path) &&
          YggIdeSchema.isBasemapAssetPath(path)) {
        set.add(YggIdeSchema.projectPathToMapRel(path));
      }
    }
    final list = set.toList()..sort();
    return list;
  }

  List<double> _suggestedBoundsForCurrentLayer(WorldMapLayerLayout layout) {
    final active = _currentActiveBasemap;
    if (active != null &&
        active.valid &&
        active.boundsBase != null &&
        active.boundsBase!.length == 4) {
      return active.boundsBase!;
    }
    return <double>[layout.minX, layout.minY, layout.maxX, layout.maxY];
  }

  Future<void> _openCalibrationForFile(
    String mapFile,
    WorldMapLayerLayout layout,
  ) async {
    final l10n = AppLocalizations.of(context)!;
    ({SvgDocument? svg, ui.Image? bitmap, bool ownedBitmap})? loaded;
    try {
      loaded = await _loadPreviewAssetForFile(mapFile);
    } catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(context)
          ..clearSnackBars()
          ..showSnackBar(
            SnackBar(content: Text(l10n.ideToastOperationError(err.toString()))),
          );
      }
      return;
    }
    if (!mounted) {
      if (loaded != null && loaded.ownedBitmap) {
        loaded.bitmap?.dispose();
      }
      return;
    }
    if (loaded == null) {
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(
          SnackBar(
            content: Text(
              l10n.ideMapBasemapErrorInvalid(
                mapFile,
                YggIdeSchema.isSvgPath(mapFile)
                    ? l10n.ideMapBasemapSvgUnsafeReason
                    : l10n.ideMapBasemapDecodeFailedReason,
              ),
            ),
          ),
        );
      return;
    }

    var bitmapAttachedToDialog = false;
    try {
      final active = _currentActiveBasemap;
      final ownedBitmap = loaded.ownedBitmap ? loaded.bitmap : null;
      final result = await showDialog<IdeBasemapCalibrationResult>(
        context: context,
        builder: (_) => _OwnedBitmapLifecycleScope(
          bitmap: ownedBitmap,
          onAttached: () {
            bitmapAttachedToDialog = true;
          },
          child: IdeWorldMapBasemapCalibrationDialog(
            mapFile: mapFile,
            svgDocument: loaded!.svg,
            bitmapImage: loaded.bitmap,
            worldMap: widget.worldMap,
            layerNodes: _currentLayerNodes(),
            gateway: widget.gateway,
            existingBasemap: active?.file == mapFile ? active : null,
            suggestedBoundsBase: _suggestedBoundsForCurrentLayer(layout),
          ),
        ),
      );
      if (result == null || !mounted) return;
      await _commitBasemapBinding(result);
    } finally {
      if (!bitmapAttachedToDialog && loaded.ownedBitmap) {
        loaded.bitmap?.dispose();
      }
    }
  }

  Future<void> _commitBasemapBinding(IdeBasemapCalibrationResult result) async {
    final l10n = AppLocalizations.of(context)!;
    final files = Map<String, String>.from(widget.filesProvider());
    final locId = _currentBasemapLocationId;
    try {
      final raw = await widget.gateway.ideUpdateLocationSpatial(
        filesJson: jsonEncode(files),
        payloadJson: jsonEncode(<String, Object?>{
          'action': 'setBasemap',
          'locationId': ?locId,
          'file': result.mapFile,
          'bounds': result.boundsInput,
        }),
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      if (map['ok'] != true) {
        throw StateError((map['error'] ?? '').toString());
      }
      final outFile = (map['file'] ?? '').toString();
      final outContent = (map['content'] ?? '').toString();
      if (outFile.isNotEmpty && widget.onSaveSpatialFiles != null) {
        await widget.onSaveSpatialFiles!(<String, String>{outFile: outContent});
      }
      if (!mounted) return;
      setState(() {
        _showBasemap = true;
        _basemapFailureDismissed = false;
      });
      _syncBasemapAsset(notify: true, force: true);
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(
          SnackBar(content: Text(l10n.ideMapBasemapSavedToast(result.mapFile))),
        );
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(
          SnackBar(content: Text(l10n.ideToastOperationError(err.toString()))),
        );
    }
  }

  Future<void> _removeCurrentBasemap() async {
    final l10n = AppLocalizations.of(context)!;
    final files = Map<String, String>.from(widget.filesProvider());
    final locId = _currentBasemapLocationId;
    try {
      final raw = await widget.gateway.ideUpdateLocationSpatial(
        filesJson: jsonEncode(files),
        payloadJson: jsonEncode(<String, Object?>{
          'action': 'clearBasemap',
          'locationId': ?locId,
        }),
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      if (map['ok'] != true) {
        throw StateError((map['error'] ?? '').toString());
      }
      final outFile = (map['file'] ?? '').toString();
      final outContent = (map['content'] ?? '').toString();
      if (outFile.isNotEmpty && widget.onSaveSpatialFiles != null) {
        await widget.onSaveSpatialFiles!(<String, String>{outFile: outContent});
      }
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(SnackBar(content: Text(l10n.ideMapBasemapRemovedToast)));
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(
          SnackBar(content: Text(l10n.ideToastOperationError(err.toString()))),
        );
    }
  }

  Future<void> _importAndCalibrateBasemap(WorldMapLayerLayout layout) async {
    final l10n = AppLocalizations.of(context)!;
    final rootPath = widget.workspaceRootPath;
    if (rootPath == null || rootPath.isEmpty) return;

    String? sourcePath;
    if (widget.pickBasemapFileOverride != null) {
      sourcePath = await widget.pickBasemapFileOverride!();
    } else {
      final picked = await FilePicker.pickFiles(
        dialogTitle: l10n.ideMapBasemapImportTitle,
        type: FileType.custom,
        allowedExtensions: const <String>['svg', 'png', 'jpg', 'jpeg', 'webp'],
      );
      if (picked.isNotEmpty) {
        sourcePath = picked.first.path;
      }
    }
    if (!mounted || sourcePath == null || sourcePath.trim().isEmpty) return;

    try {
      final normalized = sourcePath.trim().replaceAll('\\', '/');
      final rawName = normalized.split('/').last.trim();
      final safeName = rawName.replaceAll(RegExp(r'[<>:"/\\|?*\x00-\x1f]'), '_');
      final mapsDir = YggIdeSchema.activeMapsDirForWrite(
        widget.filesProvider().keys.followedBy(
          widget.workspaceNodes.map((n) => n.path),
        ),
      );
      final targetRelPath = YggIdeSchema.mapRelToProjectPath(
        safeName.isEmpty ? 'basemap.png' : safeName,
        mapsDir: mapsDir,
      );
      final raw = await widget.gateway.workspaceImportBasemap(
        rootPath: rootPath,
        sourcePath: sourcePath.trim(),
        targetRelPath: targetRelPath,
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final mapFile = (map['mapFile'] ?? '').toString().trim();
      if (mapFile.isEmpty) {
        throw StateError((map['error'] ?? '').toString());
      }
      await widget.onWorkspaceAssetsChanged?.call();
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(
          SnackBar(content: Text(l10n.ideMapBasemapImportedToast(mapFile))),
        );
      await _openCalibrationForFile(mapFile, layout);
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(
          SnackBar(content: Text(l10n.ideToastOperationError(err.toString()))),
        );
    }
  }

  Future<void> _chooseExistingAndCalibrate(WorldMapLayerLayout layout) async {
    final active = _currentActiveBasemap;
    final mapFiles = _collectAvailableMapFiles();
    final chosen = await showDialog<String>(
      context: context,
      builder: (_) => IdeWorldMapExistingBasemapDialog(
        mapFiles: mapFiles,
        currentMapFile: active?.file,
      ),
    );
    if (chosen == null || chosen.isEmpty || !mounted) return;
    await _openCalibrationForFile(chosen, layout);
  }

  void _triggerAgentDrawBasemap(
    AppLocalizations l10n,
    IdeWorldMapNode? parentNode,
  ) {
    final cb = widget.onRequestAgentDrawBasemap;
    if (cb == null) return;
    final locId = _currentBasemapLocationId;
    final targetNode =
        parentNode ??
        (locId != null ? widget.worldMap.nodeById(locId) : null);
    final prompt = targetNode != null
        ? l10n.ideMapBasemapAgentPromptLayer(targetNode.name, targetNode.id)
        : l10n.ideMapBasemapAgentPromptWorld;
    cb(prompt);
  }

  Future<void> _showBasemapMenu(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required IdeWorldMapNode? parentNode,
    required WorldMapLayerLayout layout,
  }) async {
    final btnCtx = _basemapBtnKey.currentContext;
    if (btnCtx == null) return;
    final renderBox = btnCtx.findRenderObject() as RenderBox?;
    final overlay =
        Overlay.of(context).context.findRenderObject() as RenderBox?;
    if (renderBox == null || overlay == null) return;

    final topLeft = renderBox.localToGlobal(Offset.zero, ancestor: overlay);
    final bottomRight = renderBox.localToGlobal(
      renderBox.size.bottomRight(Offset.zero),
      ancestor: overlay,
    );
    final position = RelativeRect.fromRect(
      Rect.fromPoints(
        Offset(topLeft.dx, bottomRight.dy + 4),
        Offset(bottomRight.dx, bottomRight.dy + 4),
      ),
      Offset.zero & overlay.size,
    );

    final active = _currentActiveBasemap;
    final hasActive = active != null;
    final canImport =
        widget.workspaceRootPath != null &&
        widget.workspaceRootPath!.isNotEmpty;

    final action = await showMenu<String>(
      context: context,
      position: position,
      color: tokens.surface,
      surfaceTintColor: Colors.transparent,
      elevation: 2,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(YggRadii.md),
        side: BorderSide(color: tokens.borderSubtle),
      ),
      items: <PopupMenuEntry<String>>[
        PopupMenuItem<String>(
          key: const Key('ide-map-basemap-import'),
          value: 'import',
          enabled: canImport,
          height: 34,
          child: Row(
            children: <Widget>[
              Icon(
                YggIcons.basemap,
                size: 14,
                color: canImport ? tokens.inkSecondary : tokens.inkTertiary,
              ),
              const SizedBox(width: 8),
              Text(
                l10n.ideMapBasemapImport,
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: canImport ? tokens.inkPrimary : tokens.inkTertiary,
                ),
              ),
            ],
          ),
        ),
        PopupMenuItem<String>(
          key: const Key('ide-map-basemap-existing'),
          value: 'existing',
          height: 34,
          child: Row(
            children: <Widget>[
              Icon(YggIcons.folderOpen, size: 14, color: tokens.inkSecondary),
              const SizedBox(width: 8),
              Text(
                l10n.ideMapBasemapChooseExisting,
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: tokens.inkPrimary),
              ),
            ],
          ),
        ),
        if (hasActive)
          PopupMenuItem<String>(
            key: const Key('ide-map-basemap-calibrate'),
            value: 'calibrate',
            height: 34,
            child: Row(
              children: <Widget>[
                Icon(
                  YggIcons.calibrateAnchor,
                  size: 14,
                  color: tokens.inkSecondary,
                ),
                const SizedBox(width: 8),
                Text(
                  l10n.ideMapBasemapCalibrate,
                  style: Theme.of(
                    context,
                  ).textTheme.bodySmall?.copyWith(color: tokens.inkPrimary),
                ),
              ],
            ),
          ),
        if (hasActive) ...<PopupMenuEntry<String>>[
          const PopupMenuDivider(height: 8),
          PopupMenuItem<String>(
            key: const Key('ide-map-basemap-toggle-visible'),
            value: 'toggleVisible',
            height: 34,
            child: Row(
              children: <Widget>[
                Icon(
                  _showBasemap ? YggIcons.check : YggIcons.worldMap,
                  size: 14,
                  color: tokens.inkSecondary,
                ),
                const SizedBox(width: 8),
                Text(
                  _showBasemap
                      ? l10n.ideMapBasemapHide
                      : l10n.ideMapBasemapShow,
                  style: Theme.of(
                    context,
                  ).textTheme.bodySmall?.copyWith(color: tokens.inkPrimary),
                ),
              ],
            ),
          ),
          _BasemapOpacityMenuEntry(
            label: l10n.ideMapBasemapOpacityLabel,
            initialOpacity: _basemapOpacity,
            onChanged: (double value) {
              if (!mounted) return;
              setState(() => _basemapOpacity = value.clamp(0.2, 1.0));
            },
          ),
          PopupMenuItem<String>(
            key: const Key('ide-map-basemap-remove'),
            value: 'remove',
            height: 34,
            child: Row(
              children: <Widget>[
                Icon(YggIcons.trash, size: 14, color: tokens.semanticError),
                const SizedBox(width: 8),
                Text(
                  l10n.ideMapBasemapRemove,
                  style: Theme.of(
                    context,
                  ).textTheme.bodySmall?.copyWith(color: tokens.semanticError),
                ),
              ],
            ),
          ),
        ],
        if (widget.onRequestAgentDrawBasemap != null) ...<PopupMenuEntry<String>>[
          const PopupMenuDivider(height: 8),
          PopupMenuItem<String>(
            key: const Key('ide-map-basemap-draw-agent'),
            value: 'drawAgent',
            height: 34,
            child: Row(
              children: <Widget>[
                Icon(YggIcons.sparkles, size: 14, color: tokens.inkSecondary),
                const SizedBox(width: 8),
                Text(
                  l10n.ideMapBasemapDrawWithAgent,
                  style: Theme.of(
                    context,
                  ).textTheme.bodySmall?.copyWith(color: tokens.inkPrimary),
                ),
              ],
            ),
          ),
        ],
      ],
    );

    if (!mounted || action == null) return;
    switch (action) {
      case 'import':
        await _importAndCalibrateBasemap(layout);
        break;
      case 'existing':
        await _chooseExistingAndCalibrate(layout);
        break;
      case 'calibrate':
        if (active != null && active.file.isNotEmpty) {
          await _openCalibrationForFile(active.file, layout);
        }
        break;
      case 'toggleVisible':
        setState(() => _showBasemap = !_showBasemap);
        break;
      case 'remove':
        await _removeCurrentBasemap();
        break;
      case 'drawAgent':
        _triggerAgentDrawBasemap(l10n, parentNode);
        break;
    }
  }

  WorldMapLayerLayout _syncLockedLayout({
    required bool compensateTransform,
    bool mutateTransformInPlace = false,
  }) {
    final wm = widget.worldMap;
    final parentNode = wm.nodeById(_currentParentId);
    final layerNodes = _currentLayerNodes();
    final layerKey = _currentLayerKey;
    final sameLayer = _lockedLayerKey == layerKey && _lockedLayout != null;
    final optMap = _optimisticOffsets.isEmpty
        ? null
        : <String, List<double>>{
            for (final e in _optimisticOffsets.entries) e.key: e.value.offset,
          };

    final nextLayout = computeWorldMapLayerLayout(
      worldMap: wm,
      visibleNodes: layerNodes,
      parentNode: parentNode,
      activeBasemap: _currentActiveBasemap,
      lockedLayout: sameLayer ? _lockedLayout : null,
      frozenUnpositionedCoords: sameLayer ? _frozenUnpositionedCoords : null,
      optimisticOffsets: optMap,
    );

    final nextFrozen = <String, Offset>{};
    for (final entry in nextLayout.placements.entries) {
      if (entry.value.isAutoLayout) {
        nextFrozen[entry.key] = entry.value.worldPos;
      }
    }

    _lockedLayerKey = layerKey;
    _frozenUnpositionedCoords = nextFrozen;
    _lockedLayout = nextLayout.withoutExpandDelta();

    if (compensateTransform &&
        (nextLayout.expandLeftPx.abs() > 1e-9 ||
            nextLayout.expandTopPx.abs() > 1e-9)) {
      final scale = _matrixPlanarScale(_transformCtrl.value);
      final dx = -nextLayout.expandLeftPx * scale;
      final dy = -nextLayout.expandTopPx * scale;
      if (mutateTransformInPlace) {
        _transformCtrl.value.storage[12] += dx;
        _transformCtrl.value.storage[13] += dy;
      } else {
        final m = Matrix4.copy(_transformCtrl.value);
        m.storage[12] += dx;
        m.storage[13] += dy;
        _transformCtrl.value = m;
      }
    }

    return _lockedLayout!;
  }

  double _effectiveRelZ(IdeWorldMapNode node) {
    final opt = _optimisticOffsets[node.id];
    if (opt != null && opt.offset.length >= 3) {
      return opt.offset[2];
    }
    return (node.offset != null && node.offset!.length >= 3)
        ? node.offset![2]
        : 0.0;
  }

  double _effectiveZLevel(IdeWorldMapNode node, IdeWorldMapNode? parentNode) {
    final opt = _optimisticOffsets[node.id];
    if (opt != null && opt.offset.length >= 3) {
      final parentZ = (node.independent || parentNode == null)
          ? 0.0
          : (parentNode.origin.length >= 3 ? parentNode.origin[2] : 0.0);
      return parentZ + opt.offset[2];
    }
    return node.zLevel;
  }

  List<double>? _effectiveOffsetFor(IdeWorldMapNode node) {
    final opt = _optimisticOffsets[node.id];
    if (opt != null) return opt.offset;
    return node.offset;
  }

  List<double>? _effectiveGlobalCoordFor(IdeWorldMapNode node) {
    final opt = _optimisticOffsets[node.id];
    if (opt != null && opt.offset.length >= 3) {
      final parentNode = node.independent
          ? null
          : widget.worldMap.nodeById(node.parentId);
      final origin = parentNode?.origin ?? const <double>[0.0, 0.0, 0.0];
      final ox = origin.isNotEmpty ? origin[0] : 0.0;
      final oy = origin.length >= 2 ? origin[1] : 0.0;
      final oz = origin.length >= 3 ? origin[2] : 0.0;
      return <double>[
        ox + opt.offset[0],
        oy + opt.offset[1],
        oz + opt.offset[2],
      ];
    }
    return node.globalCoord;
  }

  List<double> _distinctZLevels(
    List<IdeWorldMapNode> nodes,
    IdeWorldMapNode? parentNode,
  ) {
    final set = <double>{};
    for (final n in nodes) {
      set.add(double.parse(_effectiveZLevel(n, parentNode).toStringAsFixed(4)));
    }
    final list = set.toList()..sort();
    return list;
  }

  void _ensureValidSelection({bool notify = true}) {
    final layer = _currentLayerNodes();
    if (_selectedNodeId != null &&
        widget.worldMap.nodeById(_selectedNodeId) != null) {
      return;
    }
    final nextId = layer.isNotEmpty ? layer.first.id : null;
    if (notify) {
      setState(() {
        _selectedNodeId = nextId;
        _syncCoordInputsFromSelection();
      });
    } else {
      _selectedNodeId = nextId;
    }
  }

  String _formatAxisNumber(double v) {
    final clean = v.abs() < 1e-9 ? 0.0 : v;
    final rounded = double.parse(clean.toStringAsPrecision(5));
    if (rounded == rounded.roundToDouble()) {
      return rounded.round().toString();
    }
    return rounded.toString();
  }

  String _formatAxisForInput(double baseVal, IdeSpatialConfigModel? spatial) {
    if (spatial == null) {
      return _formatAxisNumber(baseVal);
    }
    final clean = baseVal.abs() < 1e-9 ? 0.0 : baseVal;
    if (clean == 0.0) {
      return '0${spatial.baseUnit}';
    }
    final sorted = spatial.units.entries.where((e) => e.value > 0).toList()
      ..sort((a, b) => b.value.compareTo(a.value));
    MapEntry<String, double>? chosen;
    for (final entry in sorted) {
      if (clean.abs() >= entry.value) {
        chosen = entry;
        break;
      }
    }
    final unitName = chosen?.key ?? spatial.baseUnit;
    final factor = chosen?.value ?? 1.0;
    return '${_formatAxisNumber(clean / factor)}$unitName';
  }

  void _syncCoordInputsFromSelection({Offset? dragOverride}) {
    final node = widget.worldMap.nodeById(_selectedNodeId);
    if (node == null) {
      _coordXCtrl.text = '';
      _coordYCtrl.text = '';
      _coordZCtrl.text = '';
      _coordEditorError = null;
      return;
    }
    final spatial = widget.worldMap.spatial;
    final zeroZText = spatial != null ? '0${spatial.baseUnit}' : '0';

    if (dragOverride != null) {
      _coordXCtrl.text = _formatAxisForInput(dragOverride.dx, spatial);
      _coordYCtrl.text = _formatAxisForInput(dragOverride.dy, spatial);
      _coordZCtrl.text = _formatAxisForInput(_effectiveRelZ(node), spatial);
      _coordEditorError = null;
      return;
    }

    final opt = _optimisticOffsets[node.id];
    if (opt != null) {
      final fmt = opt.formattedCoord;
      if (fmt != null && fmt.length >= 2) {
        _coordXCtrl.text = fmt[0];
        _coordYCtrl.text = fmt[1];
        _coordZCtrl.text = fmt.length >= 3 ? fmt[2] : zeroZText;
      } else {
        _coordXCtrl.text = _formatAxisForInput(opt.offset[0], spatial);
        _coordYCtrl.text = _formatAxisForInput(opt.offset[1], spatial);
        _coordZCtrl.text = _formatAxisForInput(
          opt.offset.length >= 3 ? opt.offset[2] : 0.0,
          spatial,
        );
      }
      _coordEditorError = null;
      return;
    }

    if (node.positioned) {
      if (spatial != null &&
          node.rawCoord is List &&
          (node.rawCoord as List<dynamic>).length >= 2) {
        final rawList = node.rawCoord as List<dynamic>;
        _coordXCtrl.text = rawList[0].toString().trim();
        _coordYCtrl.text = rawList[1].toString().trim();
        _coordZCtrl.text = rawList.length >= 3
            ? rawList[2].toString().trim()
            : zeroZText;
      } else if (node.offset != null && node.offset!.length >= 2) {
        _coordXCtrl.text = _formatAxisForInput(node.offset![0], spatial);
        _coordYCtrl.text = _formatAxisForInput(node.offset![1], spatial);
        _coordZCtrl.text = _formatAxisForInput(
          node.offset!.length >= 3 ? node.offset![2] : 0.0,
          spatial,
        );
      } else {
        _coordXCtrl.text = _formatAxisForInput(0.0, spatial);
        _coordYCtrl.text = _formatAxisForInput(0.0, spatial);
        _coordZCtrl.text = zeroZText;
      }
      _coordEditorError = null;
      return;
    }

    final placement = _lockedLayout?.placements[node.id];
    final pos = placement?.worldPos ?? Offset.zero;
    _coordXCtrl.text = _formatAxisForInput(pos.dx, spatial);
    _coordYCtrl.text = _formatAxisForInput(pos.dy, spatial);
    _coordZCtrl.text = zeroZText;
    _coordEditorError = null;
  }

  void _resetLockAndFit() {
    setState(() {
      _clearLayerLock(clearOptimistic: false);
      final freshLayout = _syncLockedLayout(compensateTransform: false);
      if (_lastViewport.width > 0 && _lastViewport.height > 0) {
        _fitCanvas(_lastViewport, freshLayout);
        _needsFit = false;
      } else {
        _needsFit = true;
      }
    });
  }

  double _matrixPlanarScale(Matrix4 matrix) {
    final x = matrix.storage[0];
    final y = matrix.storage[1];
    return math.sqrt(x * x + y * y);
  }

  void _onTransformChanged() {
    final s = _matrixPlanarScale(_transformCtrl.value);
    if ((s - _currentScale).abs() > 0.005 && mounted) {
      setState(() => _currentScale = s);
    }
  }

  void _fitCanvas(Size viewport, WorldMapLayerLayout layout) {
    if (viewport.width <= 0 || viewport.height <= 0) return;
    final focus = layout.primaryFocusRect;
    final double fit;
    final double tx;
    final double ty;
    if (focus != null && !focus.isEmpty) {
      final availW = math.max(1.0, viewport.width - 40);
      final availH = math.max(1.0, viewport.height - 40);
      final sx = availW / math.max(1.0, focus.width);
      final sy = availH / math.max(1.0, focus.height);
      fit = math.min(sx, sy).clamp(_minScale, 1.8).toDouble();
      final center = focus.center;
      tx = viewport.width / 2 - center.dx * fit;
      ty = viewport.height / 2 - center.dy * fit;
    } else {
      final canvasSize = layout.canvasSize;
      final sx = (viewport.width - 40) / canvasSize.width;
      final sy = (viewport.height - 40) / canvasSize.height;
      fit = math.min(sx, sy).clamp(_minScale, 1.05).toDouble();
      tx = (viewport.width - canvasSize.width * fit) / 2;
      ty = (viewport.height - canvasSize.height * fit) / 2;
    }
    _transformCtrl.value = Matrix4.identity()
      ..storage[0] = fit
      ..storage[5] = fit
      ..storage[10] = fit
      ..storage[12] = tx
      ..storage[13] = ty;
    _fitScale = fit;
    _currentScale = fit;
  }

  void _applyScaleAnchored(double nextScale, {Offset? viewportFocal}) {
    final clamped = nextScale
        .clamp(math.min(_minScale, _fitScale * 0.7), _maxScale)
        .toDouble();
    final current = _transformCtrl.value;
    final oldScale = _matrixPlanarScale(current);
    if (oldScale <= 0) return;
    final focal =
        viewportFocal ??
        Offset(_lastViewport.width / 2, _lastViewport.height / 2);
    final ratio = clamped / oldScale;
    final tx = current.storage[12];
    final ty = current.storage[13];
    final newTx = focal.dx - (focal.dx - tx) * ratio;
    final newTy = focal.dy - (focal.dy - ty) * ratio;
    _transformCtrl.value = Matrix4.identity()
      ..storage[0] = clamped
      ..storage[5] = clamped
      ..storage[10] = clamped
      ..storage[12] = newTx
      ..storage[13] = newTy;
    setState(() => _currentScale = clamped);
  }

  void _panCanvasBy(Offset screenDelta) {
    final m = Matrix4.copy(_transformCtrl.value);
    m.storage[12] += screenDelta.dx;
    m.storage[13] += screenDelta.dy;
    _transformCtrl.value = m;
  }

  void _selectSpace(String spaceId) {
    if (spaceId == _activeSpaceId) return;
    String? nextParent;
    if (spaceId != YggIdeSchema.spaceWorldId) {
      final spaceNode = widget.worldMap.nodeById(spaceId);
      if (spaceNode != null && _sameSpaceChildrenOf(spaceNode).isNotEmpty) {
        nextParent = spaceNode.id;
      }
    }
    setState(() {
      _activeSpaceId = spaceId;
      _currentParentId = nextParent;
      _selectedZLevel = null;
      _draggingNodeId = null;
      _dragWorldPos = null;
      _clearLayerLock(clearOptimistic: true);
      _syncLockedLayout(compensateTransform: false);
      _syncBasemapAsset(notify: false);
      _needsFit = true;
    });
    final layer = _currentLayerNodes();
    if (layer.isNotEmpty) {
      _selectNode(layer.first.id);
    } else {
      _syncCoordInputsFromSelection();
    }
  }

  void _navigateToParent(String? parentId, {String? spaceId}) {
    setState(() {
      if (spaceId != null) {
        _activeSpaceId = spaceId;
      }
      _currentParentId = parentId;
      _selectedZLevel = null;
      _draggingNodeId = null;
      _dragWorldPos = null;
      _clearLayerLock(clearOptimistic: true);
      _syncLockedLayout(compensateTransform: false);
      _syncBasemapAsset(notify: false);
      _needsFit = true;
    });
    final layer = _currentLayerNodes();
    if (layer.isNotEmpty &&
        (_selectedNodeId == null ||
            !layer.any((n) => n.id == _selectedNodeId))) {
      _selectNode(layer.first.id);
    } else {
      _syncCoordInputsFromSelection();
    }
  }

  void _drillIntoNode(IdeWorldMapNode node) {
    if (node.independent && node.spaceId != _activeSpaceId) {
      _selectSpace(node.spaceId);
      return;
    }
    final sameSpaceChildren = _sameSpaceChildrenOf(node);
    if (sameSpaceChildren.isEmpty) {
      final firstIndepChild = node.childrenIds
          .map(widget.worldMap.nodeById)
          .whereType<IdeWorldMapNode>()
          .where((c) => c.independent)
          .firstOrNull;
      if (firstIndepChild != null) {
        _navigateToNode(firstIndepChild);
      }
      return;
    }
    setState(() {
      _activeSpaceId = node.spaceId;
      _currentParentId = node.id;
      _selectedZLevel = null;
      _draggingNodeId = null;
      _dragWorldPos = null;
      _clearLayerLock(clearOptimistic: true);
      _syncLockedLayout(compensateTransform: false);
      _syncBasemapAsset(notify: false);
      _needsFit = true;
    });
    final layer = _currentLayerNodes();
    if (layer.isNotEmpty) {
      _selectNode(layer.first.id);
    } else {
      _syncCoordInputsFromSelection();
    }
  }

  void _navigateToNode(IdeWorldMapNode target) {
    final isIndependentRoot = target.independent && target.spaceId == target.id;
    final String? nextParent = isIndependentRoot
        ? (_sameSpaceChildrenOf(target).isNotEmpty ? target.id : null)
        : target.parentId;
    setState(() {
      _activeSpaceId = isIndependentRoot ? target.id : target.spaceId;
      _currentParentId = nextParent;
      _selectedZLevel = null;
      _draggingNodeId = null;
      _dragWorldPos = null;
      _selectedNodeId = target.id;
      _showDetails = true;
      _clearLayerLock(clearOptimistic: true);
      _syncLockedLayout(compensateTransform: false);
      _syncBasemapAsset(notify: false);
      _syncCoordInputsFromSelection();
      _needsFit = true;
    });
    unawaited(_loadLocationSlice(target.id));
  }

  void _jumpToExitAnchor(WorldMapExitAnchor anchor) {
    final target = widget.worldMap.nodeById(anchor.targetNodeId);
    if (target == null) return;
    _navigateToNode(target);
  }

  void _selectNode(String nodeId) {
    setState(() {
      _selectedNodeId = nodeId;
      _showDetails = true;
      _syncCoordInputsFromSelection();
    });
    unawaited(_loadLocationSlice(nodeId));
  }

  void _handleNodeTap(IdeWorldMapNode node) {
    if (_measureMode) {
      _handleMeasureTap(node);
      return;
    }
    final now = DateTime.now();
    final isDoubleTap =
        _lastTapNodeId == node.id &&
        _lastTapAt != null &&
        now.difference(_lastTapAt!) < const Duration(milliseconds: 340);
    _lastTapNodeId = node.id;
    _lastTapAt = now;

    if (isDoubleTap && (node.childrenIds.isNotEmpty || node.independent)) {
      _drillIntoNode(node);
      return;
    }
    _selectNode(node.id);
  }

  void _handleMeasureTap(IdeWorldMapNode node) {
    if (_measureFromId == null ||
        (_measureFromId != null && _measureToId != null)) {
      setState(() {
        _measureFromId = node.id;
        _measureToId = null;
        _measureResult = null;
        _measureError = null;
        _selectedNodeId = node.id;
        _syncCoordInputsFromSelection();
      });
      unawaited(_loadLocationSlice(node.id));
      return;
    }
    if (_measureFromId == node.id) return;
    setState(() {
      _measureToId = node.id;
      _selectedNodeId = node.id;
      _syncCoordInputsFromSelection();
    });
    unawaited(_loadLocationSlice(node.id));
    unawaited(_runMeasureQuery(_measureFromId!, node.id));
  }

  Future<void> _runMeasureQuery(String fromId, String toId) async {
    final seq = ++_measureReqSeq;
    setState(() {
      _measureLoading = true;
      _measureError = null;
    });
    try {
      final raw = await widget.gateway.ideQuerySpatialDistance(
        filesJson: jsonEncode(widget.filesProvider()),
        fromId: fromId,
        toId: toId,
        optionsJson: '{}',
      );
      final parsed = IdeSpatialDistanceResultModel.parse(raw);
      if (!mounted || seq != _measureReqSeq) return;
      setState(() {
        _measureResult = parsed;
        _measureLoading = false;
      });
    } catch (err) {
      if (!mounted || seq != _measureReqSeq) return;
      setState(() {
        _measureError = err.toString();
        _measureLoading = false;
      });
    }
  }

  Future<void> _loadLocationSlice(String focusId) async {
    final seq = ++_sliceReqSeq;
    setState(() => _sliceLoading = true);
    try {
      final raw = await widget.gateway.ideRenderLocationSlice(
        filesJson: jsonEncode(widget.filesProvider()),
        focusId: focusId,
        optionsJson: jsonEncode(<String, Object?>{
          'presentIds': widget.activePlayPresentIds,
          'maxNearby': 6,
          'excludePresent': false,
        }),
      );
      final parsed = IdeLocationSliceResultModel.parse(raw);
      if (!mounted || seq != _sliceReqSeq) return;
      setState(() {
        _sliceResult = parsed;
        _sliceLoading = false;
      });
    } catch (_) {
      if (!mounted || seq != _sliceReqSeq) return;
      setState(() {
        _sliceResult = null;
        _sliceLoading = false;
      });
    }
  }

  List<double>? _parseResolvedOffset(Map<String, dynamic> coordMap) {
    final raw = coordMap['resolvedOffset'];
    if (raw is List && raw.length >= 2) {
      final out = <double>[];
      for (final item in raw) {
        if (item is! num || !item.isFinite) return null;
        out.add(item.toDouble());
      }
      if (out.length == 2) out.add(0.0);
      return out.take(3).toList();
    }
    return null;
  }

  List<String>? _parseFormattedCoord(Map<String, dynamic> coordMap) {
    final raw = coordMap['formattedCoord'];
    if (raw is List && raw.length >= 2) {
      return raw.map((dynamic e) => e.toString().trim()).toList();
    }
    return null;
  }

  void _applyPresetInverseScale(double scaleFactor) {
    if (!scaleFactor.isFinite ||
        scaleFactor <= 0 ||
        (scaleFactor - 1.0).abs() < 1e-12) {
      return;
    }
    if (_lockedLayout != null) {
      _lockedLayout = _lockedLayout!.scaledBy(scaleFactor);
    }
    _frozenUnpositionedCoords = <String, Offset>{
      for (final entry in _frozenUnpositionedCoords.entries)
        entry.key: Offset(
          entry.value.dx * scaleFactor,
          entry.value.dy * scaleFactor,
        ),
    };
    for (final key in _optimisticOffsets.keys.toList()) {
      final cur = _optimisticOffsets[key]!;
      _optimisticOffsets[key] = cur.copyWith(
        offset: <double>[
          cur.offset[0] * scaleFactor,
          cur.offset[1] * scaleFactor,
          cur.offset.length >= 3 ? cur.offset[2] : 0.0,
        ],
      );
    }
  }

  void _markOptimisticSaveCompleted(String nodeId) {
    final opt = _optimisticOffsets[nodeId];
    if (opt == null) return;
    final current = widget.worldMap.nodeById(nodeId);
    if (current != null &&
        current.positioned &&
        current.offset != null &&
        _listDoubleNear(current.offset, opt.offset, tol: 1e-2)) {
      _optimisticOffsets.remove(nodeId);
      _frozenUnpositionedCoords.remove(nodeId);
    } else {
      _optimisticOffsets[nodeId] = opt.copyWith(saveCompleted: true);
    }
  }

  void _discardDragPreview() {
    if (_draggingNodeId == null) return;
    _draggingNodeId = null;
    _dragWorldPos = null;
    _syncCoordInputsFromSelection();
  }

  Future<void> _commitDraggedCoordinate(
    IdeWorldMapNode node,
    Offset newWorldPos,
  ) async {
    if (_savingCoord) return;
    final l10n = AppLocalizations.of(context)!;
    final files = Map<String, String>.from(widget.filesProvider());
    final hasConfig =
        widget.worldMap.hasSpatialConfig ||
        YggIdeSchema.hasSpatialDecl(files);
    final relZ = _effectiveRelZ(node);

    final prevLockedLayout = _lockedLayout;
    final prevFrozen = Map<String, Offset>.from(_frozenUnpositionedCoords);
    final prevOptimistic = Map<String, _OptimisticCoord>.from(
      _optimisticOffsets,
    );
    final prevTransform = Matrix4.copy(_transformCtrl.value);

    if (hasConfig) {
      setState(() {
        _savingCoord = true;
        _draggingNodeId = null;
        _dragWorldPos = null;
        _frozenUnpositionedCoords.remove(node.id);
        _optimisticOffsets[node.id] = _OptimisticCoord(
          offset: <double>[newWorldPos.dx, newWorldPos.dy, relZ],
          preSavePositioned: node.positioned,
          preSaveOffset: node.offset,
        );
        _syncLockedLayout(compensateTransform: true);
        if (_selectedNodeId == node.id) {
          _syncCoordInputsFromSelection();
        }
      });
    } else {
      setState(() => _savingCoord = true);
    }

    try {
      final filesToSave = <String, String>{};
      var initializedConfig = false;
      var scaleFactor = 1.0;

      if (!hasConfig) {
        final choice = await _showInitSpatialDialog(context);
        if (!mounted || choice == null) {
          return;
        }
        if (_allCurrentLayerNodesUnpositioned) {
          scaleFactor = spatialPresetScaleFactor(choice.preset);
        }
        if (choice.preset != null) {
          final initRaw = await widget.gateway.ideUpdateLocationSpatial(
            filesJson: jsonEncode(files),
            payloadJson: jsonEncode(<String, Object?>{
              'action': 'initSpatialConfig',
              'preset': choice.preset,
            }),
          );
          final initMap = jsonDecode(initRaw) as Map<String, dynamic>;
          if (initMap['ok'] != true) {
            throw StateError((initMap['error'] ?? '').toString());
          }
          final cfgFile =
              (initMap['file'] ?? YggIdeSchema.activeSpatialDeclPath(files))
                  .toString();
          final cfgContent = (initMap['content'] ?? '').toString();
          files[cfgFile] = cfgContent;
          filesToSave[cfgFile] = cfgContent;
          initializedConfig = true;
        }
      }

      final submitX = newWorldPos.dx * scaleFactor;
      final submitY = newWorldPos.dy * scaleFactor;
      final offsetPayload = relZ.abs() > 1e-6
          ? <double>[submitX, submitY, relZ]
          : <double>[submitX, submitY];

      final coordRaw = await widget.gateway.ideUpdateLocationSpatial(
        filesJson: jsonEncode(files),
        payloadJson: jsonEncode(<String, Object?>{
          'action': 'setCoord',
          'locationId': node.id,
          'offset': offsetPayload,
        }),
      );
      final coordMap = jsonDecode(coordRaw) as Map<String, dynamic>;
      if (coordMap['ok'] != true) {
        throw StateError((coordMap['error'] ?? '').toString());
      }
      final locFile = (coordMap['file'] ?? node.file).toString();
      final locContent = (coordMap['content'] ?? '').toString();
      if (locFile.isNotEmpty) {
        filesToSave[locFile] = locContent;
      }

      final resolvedOffset =
          _parseResolvedOffset(coordMap) ?? <double>[submitX, submitY, relZ];
      final formattedCoord = _parseFormattedCoord(coordMap);

      if (mounted) {
        setState(() {
          if (initializedConfig && scaleFactor != 1.0) {
            _applyPresetInverseScale(scaleFactor);
          }
          _frozenUnpositionedCoords.remove(node.id);
          _optimisticOffsets[node.id] = _OptimisticCoord(
            offset: resolvedOffset,
            preSavePositioned: node.positioned,
            preSaveOffset: node.offset,
            formattedCoord: formattedCoord,
          );
          _draggingNodeId = null;
          _dragWorldPos = null;
          _syncLockedLayout(compensateTransform: true);
          if (_selectedNodeId == node.id) {
            _syncCoordInputsFromSelection();
          }
        });
      }

      if (filesToSave.isNotEmpty && widget.onSaveSpatialFiles != null) {
        await widget.onSaveSpatialFiles!(filesToSave);
      }
      if (!mounted) return;
      setState(() {
        _markOptimisticSaveCompleted(node.id);
        _syncLockedLayout(compensateTransform: true);
        if (_selectedNodeId == node.id) {
          _syncCoordInputsFromSelection();
        }
      });
      unawaited(_loadLocationSlice(node.id));
      final msg = initializedConfig
          ? l10n.ideMapInitSpatialSavedToast(node.name)
          : l10n.ideMapSavedCoordToast(node.name);
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(SnackBar(content: Text(msg)));
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _lockedLayout = prevLockedLayout;
        _frozenUnpositionedCoords = prevFrozen;
        _optimisticOffsets
          ..clear()
          ..addAll(prevOptimistic);
        _transformCtrl.value = prevTransform;
        if (_draggingNodeId == null && _selectedNodeId == node.id) {
          _syncCoordInputsFromSelection();
        }
      });
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(
          SnackBar(content: Text(l10n.ideToastOperationError(err.toString()))),
        );
    } finally {
      if (mounted) {
        setState(() {
          _savingCoord = false;
          _discardDragPreview();
        });
      }
    }
  }

  Future<void> _commitManualCoordinate(IdeWorldMapNode node) async {
    if (_savingCoord) return;
    final l10n = AppLocalizations.of(context)!;
    final xRaw = _coordXCtrl.text.trim();
    final yRaw = _coordYCtrl.text.trim();
    final zRaw = _coordZCtrl.text.trim();

    final files = Map<String, String>.from(widget.filesProvider());
    final hasConfig =
        widget.worldMap.hasSpatialConfig ||
        YggIdeSchema.hasSpatialDecl(files);

    final prevLockedLayout = _lockedLayout;
    final prevFrozen = Map<String, Offset>.from(_frozenUnpositionedCoords);
    final prevOptimistic = Map<String, _OptimisticCoord>.from(
      _optimisticOffsets,
    );
    final prevTransform = Matrix4.copy(_transformCtrl.value);

    setState(() {
      _savingCoord = true;
      _coordEditorError = null;
    });

    try {
      final filesToSave = <String, String>{};
      var initializedConfig = false;
      var scaleFactor = 1.0;
      List<Object> submitOffset = zRaw.isEmpty
          ? <Object>[xRaw, yRaw]
          : <Object>[xRaw, yRaw, zRaw];

      if (!hasConfig) {
        final choice = await _showInitSpatialDialog(context);
        if (!mounted || choice == null) {
          return;
        }
        if (_allCurrentLayerNodesUnpositioned) {
          scaleFactor = spatialPresetScaleFactor(choice.preset);
        }
        if (choice.preset != null) {
          final initRaw = await widget.gateway.ideUpdateLocationSpatial(
            filesJson: jsonEncode(files),
            payloadJson: jsonEncode(<String, Object?>{
              'action': 'initSpatialConfig',
              'preset': choice.preset,
            }),
          );
          final initMap = jsonDecode(initRaw) as Map<String, dynamic>;
          if (initMap['ok'] != true) {
            final errMsg = (initMap['error'] ?? '').toString().trim();
            setState(() {
              _coordEditorError = errMsg.isNotEmpty
                  ? errMsg
                  : l10n.ideMapCoordInvalidError;
            });
            return;
          }
          final cfgFile =
              (initMap['file'] ?? YggIdeSchema.activeSpatialDeclPath(files))
                  .toString();
          final cfgContent = (initMap['content'] ?? '').toString();
          files[cfgFile] = cfgContent;
          filesToSave[cfgFile] = cfgContent;
          initializedConfig = true;

          // 若用户保留了未定位自动排布预填的纯数字 X/Y，按预设尺度因子平滑放大以实现零跳动
          final prevPlacement = _lockedLayout?.placements[node.id];
          if (scaleFactor != 1.0 &&
              prevPlacement != null &&
              prevPlacement.isAutoLayout) {
            final xNum = double.tryParse(xRaw);
            final yNum = double.tryParse(yRaw);
            if (xNum != null &&
                yNum != null &&
                (xNum - prevPlacement.worldPos.dx).abs() < 1e-2 &&
                (yNum - prevPlacement.worldPos.dy).abs() < 1e-2) {
              submitOffset = zRaw.isEmpty
                  ? <Object>[xNum * scaleFactor, yNum * scaleFactor]
                  : <Object>[xNum * scaleFactor, yNum * scaleFactor, zRaw];
            }
          }
        }
      }

      final coordRaw = await widget.gateway.ideUpdateLocationSpatial(
        filesJson: jsonEncode(files),
        payloadJson: jsonEncode(<String, Object?>{
          'action': 'setCoord',
          'locationId': node.id,
          'offset': submitOffset,
        }),
      );
      final coordMap = jsonDecode(coordRaw) as Map<String, dynamic>;
      if (coordMap['ok'] != true) {
        final errMsg = (coordMap['error'] ?? '').toString().trim();
        if (mounted) {
          setState(() {
            _coordEditorError = errMsg.isNotEmpty
                ? errMsg
                : l10n.ideMapCoordInvalidError;
          });
        }
        return;
      }

      final locFile = (coordMap['file'] ?? node.file).toString();
      final locContent = (coordMap['content'] ?? '').toString();
      if (locFile.isNotEmpty) {
        filesToSave[locFile] = locContent;
      }

      final fallbackX = submitOffset[0] is num
          ? (submitOffset[0] as num).toDouble()
          : (double.tryParse(submitOffset[0].toString()) ??
                (_lockedLayout?.placements[node.id]?.worldPos.dx ?? 0.0));
      final fallbackY = submitOffset[1] is num
          ? (submitOffset[1] as num).toDouble()
          : (double.tryParse(submitOffset[1].toString()) ??
                (_lockedLayout?.placements[node.id]?.worldPos.dy ?? 0.0));
      final fallbackZ = submitOffset.length >= 3
          ? (submitOffset[2] is num
                ? (submitOffset[2] as num).toDouble()
                : (double.tryParse(submitOffset[2].toString()) ??
                      _effectiveRelZ(node)))
          : 0.0;
      final resolvedOffset =
          _parseResolvedOffset(coordMap) ??
          <double>[fallbackX, fallbackY, fallbackZ];
      final formattedCoord = _parseFormattedCoord(coordMap);

      if (mounted) {
        setState(() {
          _coordEditorError = null;
          if (initializedConfig && scaleFactor != 1.0) {
            _applyPresetInverseScale(scaleFactor);
          }
          _frozenUnpositionedCoords.remove(node.id);
          _optimisticOffsets[node.id] = _OptimisticCoord(
            offset: resolvedOffset,
            preSavePositioned: node.positioned,
            preSaveOffset: node.offset,
            formattedCoord: formattedCoord,
          );
          _syncLockedLayout(compensateTransform: true);
          _syncCoordInputsFromSelection();
        });
      }

      if (filesToSave.isNotEmpty && widget.onSaveSpatialFiles != null) {
        await widget.onSaveSpatialFiles!(filesToSave);
      }
      if (!mounted) return;
      setState(() {
        _markOptimisticSaveCompleted(node.id);
        _syncLockedLayout(compensateTransform: true);
        if (_selectedNodeId == node.id) {
          _syncCoordInputsFromSelection();
        }
      });
      unawaited(_loadLocationSlice(node.id));
      final msg = initializedConfig
          ? l10n.ideMapInitSpatialSavedToast(node.name)
          : l10n.ideMapSavedCoordToast(node.name);
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(SnackBar(content: Text(msg)));
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _lockedLayout = prevLockedLayout;
        _frozenUnpositionedCoords = prevFrozen;
        _optimisticOffsets
          ..clear()
          ..addAll(prevOptimistic);
        _transformCtrl.value = prevTransform;
        _coordEditorError = err.toString();
      });
    } finally {
      if (mounted) {
        setState(() => _savingCoord = false);
      }
    }
  }

  Future<_SpatialInitChoice?> _showInitSpatialDialog(BuildContext context) {
    return showDialog<_SpatialInitChoice>(
      context: context,
      builder: (_) => const _InitSpatialConfigDialog(),
    );
  }

  String? _resolveLocationId(String? raw) {
    final trimmed = raw?.trim();
    if (trimmed == null || trimmed.isEmpty) return null;
    if (widget.worldMap.nodeById(trimmed) != null) return trimmed;
    for (final n in widget.worldMap.nodes) {
      if (n.name == trimmed) return n.id;
    }
    return trimmed;
  }

  String? get _resolvedNovelLocationId =>
      _resolveLocationId(widget.activeNovelLocationId);

  String? get _resolvedPlayLocationId =>
      _resolveLocationId(widget.activePlayLocationId);

  bool _isReachablePlayTarget(IdeWorldMapNode target) {
    final currentId = _resolvedPlayLocationId;
    if (currentId == null || currentId.isEmpty || target.id == currentId) {
      return false;
    }
    for (final e in widget.worldMap.edges) {
      if (e.from == currentId && e.to == target.id) return true;
      if (e.bidirectional && e.to == currentId && e.from == target.id) {
        return true;
      }
    }
    final currentNode = widget.worldMap.nodeById(currentId);
    if (currentNode == null) return false;
    if (currentNode.spaceId != target.spaceId) return false;
    if (currentNode.parentId == target.parentId) return true;
    if (target.parentId == currentNode.id) return true;
    if (currentNode.parentId == target.id) return true;
    return false;
  }

  String _formatCoordList(List<double> coord) {
    final spatial = widget.worldMap.spatial;
    final parts = <String>[];
    final count = coord.length >= 3 && coord[2].abs() > 1e-6 ? 3 : 2;
    for (var i = 0; i < count && i < coord.length; i++) {
      final v = coord[i];
      if (spatial != null) {
        parts.add(spatial.formatBaseLength(v));
      } else {
        final rounded = double.parse(v.toStringAsPrecision(4));
        parts.add(
          rounded == rounded.roundToDouble()
              ? rounded.round().toString()
              : rounded.toString(),
        );
      }
    }
    return parts.join(', ');
  }

  String _formatZLevel(double z) {
    final spatial = widget.worldMap.spatial;
    if (spatial != null) {
      return spatial.formatBaseLength(z);
    }
    final rounded = double.parse(z.toStringAsPrecision(4));
    return rounded == rounded.roundToDouble()
        ? rounded.round().toString()
        : rounded.toString();
  }

  String _bearingLabel(AppLocalizations l10n, int index) {
    switch (index) {
      case 0:
        return l10n.ideMapBearingEast;
      case 1:
        return l10n.ideMapBearingNortheast;
      case 2:
        return l10n.ideMapBearingNorth;
      case 3:
        return l10n.ideMapBearingNorthwest;
      case 4:
        return l10n.ideMapBearingWest;
      case 5:
        return l10n.ideMapBearingSouthwest;
      case 6:
        return l10n.ideMapBearingSouth;
      case 7:
        return l10n.ideMapBearingSoutheast;
      default:
        return l10n.ideMapBearingSame;
    }
  }

  String? _formatDragDuration(
    AppLocalizations l10n,
    double distanceBase,
    IdeSpatialConfigModel? spatial,
  ) {
    if (spatial == null ||
        !distanceBase.isFinite ||
        distanceBase < 0 ||
        spatial.timeBase.isEmpty ||
        spatial.rates.isEmpty) {
      return null;
    }
    String? rateName;
    double? rateValue;
    final defName = spatial.defaultRate;
    final defVal = spatial.rates[defName];
    if (defName.isNotEmpty && defVal != null && defVal.isFinite && defVal > 0) {
      rateName = defName;
      rateValue = defVal;
    } else {
      for (final entry in spatial.rates.entries) {
        if (entry.key.isNotEmpty && entry.value.isFinite && entry.value > 0) {
          rateName = entry.key;
          rateValue = entry.value;
          break;
        }
      }
    }
    if (rateName == null || rateValue == null) return null;
    final duration = distanceBase / rateValue;
    if (!duration.isFinite) return null;
    if (duration > 0 && duration < 0.1) {
      return l10n.ideMapDragDurationLessThan(rateName, spatial.timeBase);
    }
    final rounded = double.parse(duration.toStringAsFixed(1));
    final numLabel = rounded == rounded.roundToDouble()
        ? rounded.round().toString()
        : rounded.toStringAsFixed(1);
    return l10n.ideMapDragDurationApprox(rateName, numLabel, spatial.timeBase);
  }

  String _formatDragPreview(
    AppLocalizations l10n,
    IdeWorldMapNode draggedNode,
    Offset worldPos,
    List<IdeWorldMapNode> layerNodes,
    WorldMapLayerLayout layout,
    IdeWorldMapNode? parentNode,
  ) {
    final relZ = _effectiveRelZ(draggedNode);
    final offsetText = _formatCoordList(<double>[
      worldPos.dx,
      worldPos.dy,
      relZ,
    ]);
    final baseLine = l10n.ideMapDragOffsetPreview(offsetText);

    IdeWorldMapNode? nearest;
    Offset? nearestDelta;
    double nearestDist = double.infinity;
    final draggedZ = _effectiveZLevel(draggedNode, parentNode);
    for (final other in layerNodes) {
      if (other.id == draggedNode.id) continue;
      final otherPos = layout.placements[other.id]?.worldPos;
      if (otherPos == null) continue;
      final delta = worldPos - otherPos;
      final dz = draggedZ - _effectiveZLevel(other, parentNode);
      final d = math.sqrt(delta.dx * delta.dx + delta.dy * delta.dy + dz * dz);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = other;
        nearestDelta = delta;
      }
    }
    if (nearest == null || nearestDelta == null || !nearestDist.isFinite) {
      return baseLine;
    }
    final bearing = _bearingLabel(
      l10n,
      computeCompassBearingIndex(nearestDelta.dx, nearestDelta.dy),
    );
    final spatial = widget.worldMap.spatial;
    final distText = spatial != null
        ? spatial.formatBaseLength(nearestDist)
        : l10n.ideMapScaleUnitFallback(
            double.parse(nearestDist.toStringAsPrecision(3)).toString(),
          );
    final nearestLine = l10n.ideMapDragNearestPreview(
      nearest.name,
      bearing,
      distText,
    );
    final durationText = _formatDragDuration(l10n, nearestDist, spatial);
    if (durationText != null) {
      return '$baseLine · $nearestLine · $durationText';
    }
    return '$baseLine · $nearestLine';
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final wm = widget.worldMap;

    if (wm.nodes.isEmpty && wm.rootBasemap == null) {
      return Container(
        key: const Key('ide-vis-world-map'),
        color: tokens.canvas,
        alignment: Alignment.center,
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Icon(YggIcons.worldMap, size: 28, color: tokens.inkTertiary),
            const SizedBox(height: 10),
            Text(
              l10n.ideMapEmpty,
              style: Theme.of(
                context,
              ).textTheme.bodyMedium?.copyWith(color: tokens.inkSecondary),
            ),
          ],
        ),
      );
    }

    final parentNode = wm.nodeById(_currentParentId);
    final layerNodes = _currentLayerNodes();
    final distinctZ = _distinctZLevels(layerNodes, parentNode);
    final showFloorFilter = distinctZ.length >= 2;
    if (!showFloorFilter && _selectedZLevel != null) {
      _selectedZLevel = null;
    }

    final activeTimeOrder =
        _timelineFilterEnabled && wm.timelinePoints.isNotEmpty
        ? wm
              .timelinePoints[_timelineIndex.clamp(
                0,
                wm.timelinePoints.length - 1,
              )]
              .order
        : null;

    final layerKey = _currentLayerKey;
    final layout = (_lockedLayerKey == layerKey && _lockedLayout != null)
        ? _lockedLayout!
        : _syncLockedLayout(compensateTransform: false);
    final aggregations = _getOrComputeAggregations(
      worldMap: wm,
      layerNodes: layerNodes,
      layerKey: layerKey,
      activeTimeOrder: activeTimeOrder,
    );
    final edgeData = _getOrComputeLayerEdgesAndExits(
      worldMap: wm,
      layerNodes: layerNodes,
      layerKey: layerKey,
      layout: layout,
      currentSpaceId: _activeSpaceId,
    );

    final nodePositions = <String, Offset>{};
    final nodeZLevels = <String, double>{};
    for (final n in layerNodes) {
      final placement = layout.placements[n.id];
      final worldPos = (_draggingNodeId == n.id && _dragWorldPos != null)
          ? _dragWorldPos!
          : (placement?.worldPos ?? Offset.zero);
      nodePositions[n.id] = layout.worldToCanvas(worldPos);
      nodeZLevels[n.id] = _effectiveZLevel(n, parentNode);
    }

    final selectedNode = wm.nodeById(_selectedNodeId);
    final activeBasemap = _currentActiveBasemap;

    return Container(
      key: const Key('ide-vis-world-map'),
      color: tokens.canvas,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _buildTopToolbar(
            context,
            l10n,
            tokens,
            parentNode: parentNode,
            distinctZ: distinctZ,
            showFloorFilter: showFloorFilter,
            layout: layout,
          ),
          if (_basemapFailure != null && !_basemapFailureDismissed)
            _buildBasemapErrorBanner(context, l10n, tokens, _basemapFailure!),
          if (layout.hasAutoLayoutNodes)
            Container(
              key: const Key('ide-map-auto-layout-banner'),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
              decoration: BoxDecoration(
                color: tokens.surfaceSubtle,
                border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
              ),
              child: Row(
                children: <Widget>[
                  Icon(YggIcons.info, size: 13.5, color: tokens.inkSecondary),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      l10n.ideMapAutoLayoutNotice,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkSecondary,
                        fontSize: 11.5,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          Expanded(
            child: LayoutBuilder(
              builder: (BuildContext ctx, BoxConstraints bodyBox) {
                final wide = bodyBox.maxWidth >= 680;
                final canvasArea = _buildInteractiveCanvas(
                  ctx,
                  l10n,
                  tokens,
                  layout: layout,
                  parentNode: parentNode,
                  activeBasemap: activeBasemap,
                  layerNodes: layerNodes,
                  nodePositions: nodePositions,
                  nodeZLevels: nodeZLevels,
                  aggregations: aggregations,
                  inLayerEdges: edgeData.inLayerEdges,
                  exitAnchors: edgeData.exitAnchors,
                );
                if (!_showDetails || selectedNode == null) {
                  return canvasArea;
                }
                final details = _buildDetailsPanel(
                  ctx,
                  l10n,
                  tokens,
                  node: selectedNode,
                  aggregation: aggregations[selectedNode.id],
                  compact: !wide,
                );
                if (wide) {
                  return Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      Expanded(child: canvasArea),
                      Container(
                        width: 288,
                        decoration: BoxDecoration(
                          color: tokens.surface,
                          border: Border(
                            left: BorderSide(color: tokens.borderSubtle),
                          ),
                        ),
                        child: details,
                      ),
                    ],
                  );
                }
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    Expanded(child: canvasArea),
                    Container(
                      height: math.min(220.0, bodyBox.maxHeight * 0.42),
                      decoration: BoxDecoration(
                        color: tokens.surface,
                        border: Border(
                          top: BorderSide(color: tokens.borderSubtle),
                        ),
                      ),
                      child: details,
                    ),
                  ],
                );
              },
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildBasemapErrorBanner(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    _BasemapLoadFailure failure,
  ) {
    final String message;
    switch (failure.kind) {
      case _BasemapFailureKind.missing:
        message = l10n.ideMapBasemapErrorMissing(failure.file);
        break;
      case _BasemapFailureKind.unsafeSvg:
        message = l10n.ideMapBasemapErrorInvalid(
          failure.file,
          l10n.ideMapBasemapSvgUnsafeReason,
        );
        break;
      case _BasemapFailureKind.decodeFailed:
        message = l10n.ideMapBasemapErrorInvalid(
          failure.file,
          l10n.ideMapBasemapDecodeFailedReason,
        );
        break;
      case _BasemapFailureKind.invalidYaml:
        message = l10n.ideMapBasemapErrorInvalid(
          failure.file,
          (failure.detail != null && failure.detail!.trim().isNotEmpty)
              ? failure.detail!.trim()
              : l10n.ideMapCalibInvalidBounds,
        );
        break;
    }

    return Container(
      key: const Key('ide-map-basemap-error-banner'),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
      decoration: BoxDecoration(
        color: tokens.semanticWarningSoft,
        border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
      ),
      child: Row(
        children: <Widget>[
          Icon(YggIcons.warning, size: 13.5, color: tokens.semanticWarning),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: tokens.inkPrimary,
                fontSize: 11.5,
              ),
            ),
          ),
          const SizedBox(width: 6),
          YggChromeIconButton(
            key: const Key('ide-map-basemap-error-dismiss'),
            icon: YggIcons.close,
            tooltip: l10n.ideMapBasemapDismissNotice,
            size: 22,
            iconSize: 13,
            onPressed: () => setState(() => _basemapFailureDismissed = true),
          ),
        ],
      ),
    );
  }

  Widget _buildTopToolbar(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required IdeWorldMapNode? parentNode,
    required List<double> distinctZ,
    required bool showFloorFilter,
    required WorldMapLayerLayout layout,
  }) {
    final wm = widget.worldMap;
    final breadcrumbs = <({String? parentId, String label})>[];
    if (_activeSpaceId == YggIdeSchema.spaceWorldId) {
      breadcrumbs.add((parentId: null, label: l10n.ideMapWorldRoot));
    }
    if (parentNode != null) {
      final chainIds = <String>[
        ...parentNode.ancestors,
        if (!parentNode.ancestors.contains(parentNode.id)) parentNode.id,
      ];
      for (final ancId in chainIds) {
        final anc = wm.nodeById(ancId);
        if (anc == null) continue;
        if (_activeSpaceId != YggIdeSchema.spaceWorldId &&
            anc.spaceId != _activeSpaceId) {
          continue;
        }
        breadcrumbs.add((parentId: anc.id, label: anc.name));
      }
    } else if (_activeSpaceId != YggIdeSchema.spaceWorldId) {
      final sp = wm.nodeById(_activeSpaceId);
      breadcrumbs.add((parentId: null, label: sp?.name ?? _activeSpaceId));
    }

    final canBackToParent =
        _currentParentId != null &&
        !(_activeSpaceId != YggIdeSchema.spaceWorldId &&
            _currentParentId == _activeSpaceId);

    return Container(
      key: const Key('ide-map-toolbar'),
      height: 36,
      padding: const EdgeInsets.symmetric(horizontal: 8),
      decoration: BoxDecoration(
        color: tokens.surface,
        border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
      ),
      child: LayoutBuilder(
        builder: (BuildContext ctx, BoxConstraints barBox) {
          final narrow = barBox.maxWidth < 580;
          final hasTimeline = wm.timelinePoints.isNotEmpty;
          final compactZoom =
              barBox.maxWidth <
              (showFloorFilter ? 560 : 500) + (hasTimeline ? 90 : 0);
          final hasActiveBasemap = _currentActiveBasemap != null;
          Widget divider() => Container(
            width: 1,
            height: 16,
            margin: const EdgeInsets.symmetric(horizontal: 6),
            color: tokens.borderSubtle,
          );
          return Row(
            children: <Widget>[
              Expanded(
                child: SingleChildScrollView(
                  key: const Key('ide-map-breadcrumbs'),
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: <Widget>[
                      if (wm.spaces.length > 1) ...<Widget>[
                        YggCompactDropdown<String>(
                          key: const Key('ide-map-space-dropdown'),
                          leadingIcon: YggIcons.spacePartition,
                          prefixLabel: narrow ? null : l10n.ideMapSpacePrefix,
                          maxWidth: narrow ? 92 : 148,
                          height: 26,
                          value: _activeSpaceId,
                          onSelected: _selectSpace,
                          options: wm.spaces
                              .map(
                                (s) => YggDropdownOption<String>(
                                  value: s.id,
                                  label: s.id == YggIdeSchema.spaceWorldId
                                      ? l10n.ideMapWorldRoot
                                      : s.name,
                                  itemKey: Key('ide-map-space-opt-${s.id}'),
                                ),
                              )
                              .toList(),
                        ),
                        divider(),
                      ],
                      if (canBackToParent) ...<Widget>[
                        YggChromeIconButton(
                          key: const Key('ide-map-back-parent-btn'),
                          icon: YggIcons.chevronLeft,
                          tooltip: l10n.ideMapBackToParent,
                          size: 28,
                          iconSize: 15,
                          onPressed: () {
                            final grandParent = parentNode?.parentId;
                            if (_activeSpaceId != YggIdeSchema.spaceWorldId &&
                                grandParent != null &&
                                wm.nodeById(grandParent)?.spaceId !=
                                    _activeSpaceId) {
                              _navigateToParent(_activeSpaceId);
                            } else {
                              _navigateToParent(grandParent);
                            }
                          },
                        ),
                        const SizedBox(width: 2),
                      ],
                      for (var i = 0; i < breadcrumbs.length; i++) ...<Widget>[
                        if (i > 0)
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 2),
                            child: Icon(
                              YggIcons.chevronRight,
                              size: 12,
                              color: tokens.inkTertiary,
                            ),
                          ),
                        InkWell(
                          key: Key(
                            'ide-map-crumb-${breadcrumbs[i].parentId ?? "root"}',
                          ),
                          borderRadius: BorderRadius.circular(4),
                          onTap: i == breadcrumbs.length - 1
                              ? null
                              : () =>
                                    _navigateToParent(breadcrumbs[i].parentId),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 5,
                              vertical: 3,
                            ),
                            child: Text(
                              breadcrumbs[i].label,
                              style: Theme.of(context).textTheme.labelSmall
                                  ?.copyWith(
                                    fontSize: 12,
                                    color: i == breadcrumbs.length - 1
                                        ? tokens.inkPrimary
                                        : tokens.inkSecondary,
                                    fontWeight: i == breadcrumbs.length - 1
                                        ? FontWeight.w600
                                        : FontWeight.w500,
                                  ),
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 6),
              if (showFloorFilter) ...<Widget>[
                YggCompactDropdown<String>(
                  key: const Key('ide-map-floor-dropdown'),
                  leadingIcon: YggIcons.elevation,
                  prefixLabel: narrow ? null : l10n.ideMapFloorPrefix,
                  maxWidth: narrow ? 82 : 126,
                  height: 26,
                  value: _selectedZLevel == null
                      ? '__all__'
                      : _selectedZLevel!.toStringAsFixed(4),
                  onSelected: (String v) {
                    setState(() {
                      _selectedZLevel = v == '__all__'
                          ? null
                          : double.tryParse(v);
                    });
                  },
                  options: <YggDropdownOption<String>>[
                    YggDropdownOption<String>(
                      value: '__all__',
                      label: l10n.ideMapFloorAll,
                      itemKey: const Key('ide-map-floor-opt-all'),
                    ),
                    for (final z in distinctZ)
                      YggDropdownOption<String>(
                        value: z.toStringAsFixed(4),
                        label: _formatZLevel(z),
                        itemKey: Key(
                          'ide-map-floor-opt-${z.toStringAsFixed(4)}',
                        ),
                      ),
                  ],
                ),
                divider(),
              ],
              if (hasTimeline) ...<Widget>[
                YggSegmentedControl<bool>(
                  key: const Key('ide-map-timeline-toggle'),
                  compact: true,
                  value: _timelineFilterEnabled,
                  onChanged: (enabled) =>
                      setState(() => _timelineFilterEnabled = enabled),
                  options: <YggSegmentedOption<bool>>[
                    YggSegmentedOption<bool>(
                      value: false,
                      label: l10n.ideMapTimelineAll,
                      itemKey: const Key('ide-map-timeline-all-btn'),
                    ),
                    YggSegmentedOption<bool>(
                      value: true,
                      label: l10n.ideMapTimelineFilter,
                      itemKey: const Key('ide-map-timeline-filter-btn'),
                    ),
                  ],
                ),
                divider(),
              ],
              KeyedSubtree(
                key: _basemapBtnKey,
                child: YggChromeIconButton(
                  key: const Key('ide-map-basemap-btn'),
                  icon: YggIcons.basemap,
                  tooltip: l10n.ideMapBasemapTooltip,
                  active: hasActiveBasemap && _showBasemap,
                  size: 28,
                  iconSize: 15,
                  onPressed: () => _showBasemapMenu(
                    ctx,
                    l10n,
                    tokens,
                    parentNode: parentNode,
                    layout: layout,
                  ),
                ),
              ),
              const SizedBox(width: 2),
              YggChromeIconButton(
                key: const Key('ide-map-edit-toggle'),
                icon: YggIcons.movePosition,
                tooltip: l10n.ideMapEditToggle,
                active: _editMode,
                size: 28,
                iconSize: 15,
                onPressed: () => setState(() {
                  _editMode = !_editMode;
                  if (_editMode) {
                    _measureMode = false;
                    _coordEditorError = null;
                    _syncCoordInputsFromSelection();
                  } else {
                    _coordEditorError = null;
                  }
                }),
              ),
              const SizedBox(width: 2),
              YggChromeIconButton(
                key: const Key('ide-map-measure-toggle'),
                icon: YggIcons.ruler,
                tooltip: l10n.ideMapMeasureToggle,
                active: _measureMode,
                size: 28,
                iconSize: 15,
                onPressed: () => setState(() {
                  _measureMode = !_measureMode;
                  if (_measureMode) {
                    _editMode = false;
                  } else {
                    _measureFromId = null;
                    _measureToId = null;
                    _measureResult = null;
                    _measureError = null;
                  }
                }),
              ),
              divider(),
              if (!compactZoom)
                Container(
                  key: const Key('ide-map-zoom-group'),
                  height: 28,
                  padding: const EdgeInsets.symmetric(horizontal: 2),
                  decoration: BoxDecoration(
                    color: tokens.surfaceSubtle,
                    borderRadius: BorderRadius.circular(YggRadii.sm),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      YggChromeIconButton(
                        key: const Key('ide-map-zoom-out'),
                        icon: YggIcons.zoomOut,
                        tooltip: l10n.ideVisZoomOutTooltip,
                        size: 24,
                        iconSize: 13.5,
                        onPressed: () =>
                            _applyScaleAnchored(_currentScale * 0.8),
                      ),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                        child: Text(
                          '${(_currentScale * 100).round()}%',
                          key: const Key('ide-map-zoom-pct'),
                          style: yggMonoTextStyle(
                            base: Theme.of(context).textTheme.labelSmall,
                            platform: Theme.of(context).platform,
                            fontSize: 11,
                            color: tokens.inkPrimary,
                          ),
                        ),
                      ),
                      YggChromeIconButton(
                        key: const Key('ide-map-zoom-in'),
                        icon: YggIcons.zoomIn,
                        tooltip: l10n.ideVisZoomInTooltip,
                        size: 24,
                        iconSize: 13.5,
                        onPressed: () =>
                            _applyScaleAnchored(_currentScale * 1.25),
                      ),
                      Container(
                        width: 1,
                        height: 14,
                        margin: const EdgeInsets.symmetric(horizontal: 2),
                        color: tokens.borderSubtle,
                      ),
                      YggChromeIconButton(
                        key: const Key('ide-map-zoom-fit'),
                        icon: YggIcons.fitAll,
                        tooltip: l10n.ideVisZoomFitAll,
                        size: 24,
                        iconSize: 13.5,
                        onPressed: _resetLockAndFit,
                      ),
                    ],
                  ),
                )
              else
                YggChromeIconButton(
                  key: const Key('ide-map-zoom-fit'),
                  icon: YggIcons.fitAll,
                  tooltip: l10n.ideVisZoomFitAll,
                  size: 28,
                  iconSize: 15,
                  onPressed: _resetLockAndFit,
                ),
              divider(),
              YggChromeIconButton(
                key: const Key('ide-map-details-toggle'),
                icon: YggIcons.panelRight,
                tooltip: _showDetails
                    ? l10n.ideMapDetailsCollapse
                    : l10n.ideMapDetailsExpand,
                active: _showDetails,
                size: 28,
                iconSize: 15,
                onPressed: () => setState(() => _showDetails = !_showDetails),
              ),
            ],
          );
        },
      ),
    );
  }

  Widget _buildInteractiveCanvas(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required WorldMapLayerLayout layout,
    required IdeWorldMapNode? parentNode,
    required IdeWorldMapBasemapModel? activeBasemap,
    required List<IdeWorldMapNode> layerNodes,
    required Map<String, Offset> nodePositions,
    required Map<String, double> nodeZLevels,
    required Map<String, WorldMapNodeAggregation> aggregations,
    required List<IdeWorldMapEdge> inLayerEdges,
    required List<WorldMapExitAnchor> exitAnchors,
  }) {
    final scaleSpec = computeNiceScaleBar(
      pixelsPerBaseUnit: layout.basePxPerWorldUnit * _currentScale,
      spatial: widget.worldMap.spatial,
    );
    final scaleLabel = scaleSpec.hasSpatialUnit
        ? '${scaleSpec.numericValue} ${scaleSpec.unitName}'
        : l10n.ideMapScaleUnitFallback(scaleSpec.numericValue);

    final draggedNode = _draggingNodeId != null
        ? widget.worldMap.nodeById(_draggingNodeId)
        : null;

    Rect? basemapRect;
    if (activeBasemap != null &&
        activeBasemap.valid &&
        activeBasemap.boundsBase != null &&
        activeBasemap.boundsBase!.length == 4) {
      final b = activeBasemap.boundsBase!;
      final topLeft = layout.worldToCanvas(Offset(b[0], b[3]));
      final bottomRight = layout.worldToCanvas(Offset(b[2], b[1]));
      basemapRect = Rect.fromPoints(topLeft, bottomRight);
    }
    final basemapPalette = SvgThemePalette.fromTokens(
      tokens,
      isDark: Theme.of(context).brightness == Brightness.dark,
    );
    final baseFontStyle = Theme.of(context).textTheme.bodySmall;
    final visualScale = computeMapNodeVisualScale(_currentScale);
    final activityCounts = <String, int>{
      for (final node in layerNodes)
        node.id:
            (aggregations[node.id]?.totalCharacters ?? 0) +
            (aggregations[node.id]?.totalEvents ?? 0),
    };
    final measureEndpointIds = <String>{
      if (_measureMode && _measureFromId != null) _measureFromId!,
      if (_measureMode && _measureToId != null) _measureToId!,
    };
    final timeHotIds = <String>{
      for (final node in layerNodes)
        if (aggregations[node.id]?.hasExactTimeEvent ?? false) node.id,
    };
    final visibleLabelIds = computeVisibleMapLabelIds(
      nodes: layerNodes,
      nodePositions: nodePositions,
      scale: _currentScale,
      activityCounts: activityCounts,
      selectedNodeId: _selectedNodeId,
      hoveredNodeId: _hoveredNodeId,
      draggingNodeId: _draggingNodeId,
      playLocationId: _resolvedPlayLocationId,
      novelLocationId: _resolvedNovelLocationId,
      measureEndpointIds: measureEndpointIds,
      timeHotIds: timeHotIds,
    );

    // 提升交互节点 Z 序：悬停 / 拖拽 / 选中节点最后渲染，绝不被邻居压盖
    int zPriority(IdeWorldMapNode node) {
      if (_draggingNodeId == node.id) return 5;
      if (_hoveredNodeId == node.id) return 4;
      if (_selectedNodeId == node.id) return 3;
      if (node.childrenIds.isNotEmpty || node.independent) return 2;
      if ((activityCounts[node.id] ?? 0) > 0) return 1;
      return 0;
    }

    final orderedLayerNodes = List<IdeWorldMapNode>.from(layerNodes)
      ..sort((a, b) {
        final za = zPriority(a);
        final zb = zPriority(b);
        if (za != zb) return za - zb;
        return a.id.compareTo(b.id);
      });

    return LayoutBuilder(
      builder: (BuildContext ctx, BoxConstraints vp) {
        final viewport = Size(vp.maxWidth, vp.maxHeight);
        _lastViewport = viewport;
        if (_needsFit && viewport.width > 0 && viewport.height > 0) {
          _needsFit = false;
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (!mounted) return;
            setState(() => _fitCanvas(viewport, _lockedLayout ?? layout));
          });
        }

        return Stack(
          children: <Widget>[
            Positioned.fill(
              child: InteractiveViewer(
                key: const Key('ide-map-interactive-viewer'),
                transformationController: _transformCtrl,
                constrained: false,
                panEnabled: !_editMode,
                scaleEnabled: true,
                minScale: math.min(_minScale, _fitScale * 0.7),
                maxScale: _maxScale,
                boundaryMargin: const EdgeInsets.all(800),
                child: SizedBox(
                  width: layout.canvasSize.width,
                  height: layout.canvasSize.height,
                  child: Stack(
                    clipBehavior: Clip.none,
                    children: <Widget>[
                      // 静态底图层（点阵、经纬线与 SVG/位图底图）独立 RepaintBoundary 隔离
                      Positioned.fill(
                        child: IgnorePointer(
                          child: RepaintBoundary(
                            child: CustomPaint(
                              key: const Key('ide-map-static-paint'),
                              painter: WorldMapStaticLayerPainter(
                                layout: layout,
                                tokens: tokens,
                                basemapRect: basemapRect,
                                basemapSvg: _loadedBasemapSvg,
                                basemapBitmap: _loadedBasemapBitmap,
                                basemapPalette: basemapPalette,
                                basemapOpacity: _basemapOpacity,
                                basemapVisible: _showBasemap,
                                basemapFontFamily: baseFontStyle?.fontFamily,
                                basemapFontFallback:
                                    baseFontStyle?.fontFamilyFallback,
                              ),
                            ),
                          ),
                        ),
                      ),
                      // 动态通道与测距覆盖层独立 RepaintBoundary 隔离（保留既有 basemap 属性契约）
                      Positioned.fill(
                        child: GestureDetector(
                          behavior: HitTestBehavior.translucent,
                          onPanUpdate: _editMode
                              ? (DragUpdateDetails d) =>
                                    _panCanvasBy(d.delta * _currentScale)
                              : null,
                          child: RepaintBoundary(
                            child: CustomPaint(
                              key: const Key('ide-map-canvas-paint'),
                              painter: WorldMapCanvasPainter(
                                layout: layout,
                                inLayerEdges: inLayerEdges,
                                exitAnchors: exitAnchors,
                                nodePositions: nodePositions,
                                nodeZLevels: nodeZLevels,
                                tokens: tokens,
                                scale: _currentScale,
                                labelStyle: Theme.of(ctx).textTheme.labelSmall,
                                selectedZLevel: _selectedZLevel,
                                selectedNodeId: _selectedNodeId,
                                hoveredNodeId: _hoveredNodeId,
                                measureFromId: _measureFromId,
                                measureToId: _measureToId,
                                measureResult: _measureResult,
                                basemapRect: basemapRect,
                                basemapSvg: _loadedBasemapSvg,
                                basemapBitmap: _loadedBasemapBitmap,
                                basemapPalette: basemapPalette,
                                basemapOpacity: _basemapOpacity,
                                basemapVisible: _showBasemap,
                                basemapFontFamily: baseFontStyle?.fontFamily,
                                basemapFontFallback:
                                    baseFontStyle?.fontFamilyFallback,
                                paintStaticBackground: false,
                              ),
                            ),
                          ),
                        ),
                      ),
                      // 跨层与跨独立空间出口锚点（几何中心对齐 anchor.canvasPosition）
                      for (final anchor in exitAnchors)
                        Positioned(
                          left: anchor.canvasPosition.dx - 90,
                          top: anchor.canvasPosition.dy - 12,
                          width: 180,
                          child: Align(
                            alignment: Alignment.topCenter,
                            child: _ExitAnchorChip(
                              anchor: anchor,
                              l10n: l10n,
                              onTap: () => _jumpToExitAnchor(anchor),
                            ),
                          ),
                        ),
                      // 精准对心地图节点（符号圆心严格对齐 canvasPos）
                      for (final node in orderedLayerNodes)
                        _buildNodeWidget(
                          ctx,
                          l10n,
                          tokens,
                          node: node,
                          parentNode: parentNode,
                          canvasPos: nodePositions[node.id] ?? Offset.zero,
                          placement: layout.placements[node.id],
                          aggregation: aggregations[node.id],
                          layout: layout,
                          showLabel: visibleLabelIds.contains(node.id),
                          visualScale: visualScale,
                        ),
                    ],
                  ),
                ),
              ),
            ),
            // 顶部测距提示/对比悬浮卡
            if (_measureMode)
              Positioned(
                top: 10,
                left: 12,
                right: 68,
                child: Align(
                  alignment: Alignment.topLeft,
                  child: _buildMeasureOverlayCard(ctx, l10n, tokens),
                ),
              ),
            // 拖拽实时物理偏移与近邻浮标（弹窗或保存期间隐藏，避免滞留遮罩背后）
            if (draggedNode != null && _dragWorldPos != null && !_savingCoord)
              Positioned(
                top: 10,
                left: 12,
                right: 68,
                child: Align(
                  alignment: Alignment.topCenter,
                  child: Container(
                    key: const Key('ide-map-drag-preview'),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 5,
                    ),
                    decoration: BoxDecoration(
                      color: tokens.accentPrimary,
                      borderRadius: BorderRadius.circular(YggRadii.sm),
                    ),
                    child: Text(
                      _formatDragPreview(
                        l10n,
                        draggedNode,
                        _dragWorldPos!,
                        layerNodes,
                        layout,
                        parentNode,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: Theme.of(context).colorScheme.onPrimary,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                ),
              ),
            // 右上角极简指北针
            Positioned(
              top: 12,
              right: 12,
              child: WorldMapCompassWidget(northLabel: l10n.ideMapNorthShort),
            ),
            // 左下角实时动态物理比例尺
            Positioned(
              left: 12,
              bottom: 12,
              child: WorldMapScaleBarWidget(
                spec: scaleSpec,
                displayLabel: scaleLabel,
              ),
            ),
            if (_timelineFilterEnabled &&
                widget.worldMap.timelinePoints.isNotEmpty)
              Positioned(
                left: vp.maxWidth >= 520 ? 168 : 12,
                right: 12,
                bottom: vp.maxWidth >= 520 ? 12 : 52,
                child: Align(
                  alignment: vp.maxWidth >= 520
                      ? Alignment.centerRight
                      : Alignment.center,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 460),
                    child: _buildTimelineFloatingBar(
                      ctx,
                      l10n,
                      tokens,
                      widget.worldMap.timelinePoints,
                    ),
                  ),
                ),
              ),
          ],
        );
      },
    );
  }

  WorldMapNodeShape _resolveNodeShape(IdeWorldMapNode node, bool isAuto) {
    if (node.independent) return WorldMapNodeShape.independent;
    if (isAuto) return WorldMapNodeShape.unpositioned;
    if (node.childrenIds.isNotEmpty) return WorldMapNodeShape.compound;
    return WorldMapNodeShape.standard;
  }

  String _buildNodeTooltip(
    AppLocalizations l10n, {
    required IdeWorldMapNode node,
    required bool isAuto,
    required bool isPlayLoc,
    required bool isNovelLoc,
    required int totalChars,
    required int totalEvents,
  }) {
    final lines = <String>[
      node.type.isNotEmpty ? '${node.name} · ${node.type}' : node.name,
    ];
    final tags = <String>[
      if (isPlayLoc) l10n.ideMapActivePlayBadge,
      if (isNovelLoc) l10n.ideMapActiveNovelBadge,
      if (node.independent) l10n.ideMapIndependentBadge,
      if (isAuto) l10n.ideMapAutoLayoutBadge,
      if (node.childrenIds.isNotEmpty)
        l10n.ideMapHasChildrenHint(node.childrenIds.length),
    ];
    if (tags.isNotEmpty) {
      lines.add(tags.join(' · '));
    }
    if (totalChars > 0 || totalEvents > 0) {
      lines.add(l10n.ideMapNodeStatsBadge(totalChars, totalEvents));
    }
    return lines.join('\n');
  }

  Widget _buildNodeWidget(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required IdeWorldMapNode node,
    required IdeWorldMapNode? parentNode,
    required Offset canvasPos,
    required WorldMapNodePlacement? placement,
    required WorldMapNodeAggregation? aggregation,
    required WorldMapLayerLayout layout,
    required bool showLabel,
    required double visualScale,
  }) {
    const slotWidth = 120.0;
    const markerSize = 36.0;
    final selected = _selectedNodeId == node.id;
    final isHovered = _hoveredNodeId == node.id;
    final isAuto = placement?.isAutoLayout ?? !node.positioned;
    final isNovelLoc = _resolvedNovelLocationId == node.id;
    final isPlayLoc = _resolvedPlayLocationId == node.id;
    final isMeasureEndpoint =
        _measureMode && (_measureFromId == node.id || _measureToId == node.id);
    final isMeasureVia =
        _measureMode && (_measureResult?.route.via.contains(node.id) ?? false);
    final isOffFloor =
        _selectedZLevel != null &&
        (_effectiveZLevel(node, parentNode) - _selectedZLevel!).abs() > 1e-6;
    final isFogUnvisited =
        widget.visitedLocations != null &&
        !widget.visitedLocations!.contains(node.id);
    final isTimeHot = aggregation?.hasExactTimeEvent ?? false;

    final opacity = isOffFloor ? 0.28 : (isFogUnvisited ? 0.55 : 1.0);
    final totalChars = aggregation?.totalCharacters ?? 0;
    final totalEvents = aggregation?.totalEvents ?? 0;
    final activityCount = totalChars + totalEvents;
    final isPrimaryHub = node.childrenIds.isNotEmpty || node.independent;
    final emphasized =
        selected ||
        isHovered ||
        isPlayLoc ||
        isNovelLoc ||
        isMeasureEndpoint ||
        isMeasureVia ||
        isTimeHot;
    final isQuietLeaf = !isPrimaryHub && !isAuto && activityCount == 0 && !emphasized;
    final shape = _resolveNodeShape(node, isAuto);
    final tooltip = _buildNodeTooltip(
      l10n,
      node: node,
      isAuto: isAuto,
      isPlayLoc: isPlayLoc,
      isNovelLoc: isNovelLoc,
      totalChars: totalChars,
      totalEvents: totalEvents,
    );

    return Positioned(
      key: Key('ide-map-node-slot-${node.id}'),
      left: canvasPos.dx - slotWidth / 2,
      top: canvasPos.dy - markerSize / 2,
      width: slotWidth,
      child: Align(
        alignment: Alignment.topCenter,
        child: Opacity(
          opacity: opacity,
          child: _MapLocationNode(
            nodeKey: Key('ide-map-node-${node.id}'),
            markerKey: Key('ide-map-node-marker-${node.id}'),
            badgeKey: Key('ide-map-node-badge-${node.id}'),
            name: node.name,
            tooltip: tooltip,
            shape: shape,
            hasChildren: node.childrenIds.isNotEmpty,
            isAutoLayout: isAuto,
            isPrimaryHub: isPrimaryHub,
            isQuietLeaf: isQuietLeaf,
            isSelected: selected,
            isHoveredExternal: isHovered,
            isPlayLocation: isPlayLoc,
            isNovelLocation: isNovelLoc,
            isTimeHot: isTimeHot,
            isMeasureEndpoint: isMeasureEndpoint,
            isMeasureVia: isMeasureVia,
            activityCount: activityCount,
            markerSize: markerSize,
            visualScale: visualScale,
            showLabel: showLabel,
            editMode: _editMode,
            onHoverChanged: (bool hovered) {
              if (!mounted) return;
              if (hovered) {
                if (_hoveredNodeId != node.id) {
                  setState(() => _hoveredNodeId = node.id);
                }
              } else if (_hoveredNodeId == node.id) {
                setState(() => _hoveredNodeId = null);
              }
            },
            onTap: () => _handleNodeTap(node),
            onPanStart: _editMode
                ? (_) {
                    if (_savingCoord) return;
                    final changedSelection = _selectedNodeId != node.id;
                    final startWorld = placement?.worldPos ?? Offset.zero;
                    setState(() {
                      _draggingNodeId = node.id;
                      _dragWorldPos = startWorld;
                      _selectedNodeId = node.id;
                      _syncCoordInputsFromSelection(dragOverride: startWorld);
                    });
                    if (changedSelection || _sliceResult?.focusId != node.id) {
                      unawaited(_loadLocationSlice(node.id));
                    }
                  }
                : null,
            onPanUpdate: _editMode
                ? (DragUpdateDetails d) {
                    if (_savingCoord || _draggingNodeId != node.id) return;
                    final cur =
                        _dragWorldPos ?? placement?.worldPos ?? Offset.zero;
                    final deltaWorld = layout.canvasDeltaToWorldDelta(
                      d.delta,
                      1.0,
                    );
                    final nextWorld = cur + deltaWorld;
                    setState(() {
                      _dragWorldPos = nextWorld;
                      if (_selectedNodeId == node.id) {
                        _syncCoordInputsFromSelection(dragOverride: nextWorld);
                      }
                    });
                  }
                : null,
            onPanEnd: _editMode
                ? (_) {
                    if (_savingCoord ||
                        _draggingNodeId != node.id ||
                        _dragWorldPos == null) {
                      return;
                    }
                    final targetPos = _dragWorldPos!;
                    unawaited(_commitDraggedCoordinate(node, targetPos));
                  }
                : null,
            onPanCancel: _editMode
                ? () {
                    if (_savingCoord || _draggingNodeId != node.id) return;
                    setState(_discardDragPreview);
                  }
                : null,
          ),
        ),
      ),
    );
  }

  Widget _buildMeasureOverlayCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final wm = widget.worldMap;
    final fromNode = wm.nodeById(_measureFromId);
    final toNode = wm.nodeById(_measureToId);

    Widget body;
    if (fromNode == null) {
      body = Text(
        l10n.ideMapMeasurePromptStart,
        style: Theme.of(
          context,
        ).textTheme.labelSmall?.copyWith(color: tokens.inkSecondary),
      );
    } else if (toNode == null) {
      body = Text(
        l10n.ideMapMeasurePromptEnd(fromNode.name),
        style: Theme.of(
          context,
        ).textTheme.labelSmall?.copyWith(color: tokens.inkSecondary),
      );
    } else if (_measureLoading) {
      body = Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          SizedBox(
            width: 12,
            height: 12,
            child: CircularProgressIndicator(
              strokeWidth: 1.8,
              color: tokens.accentPrimary,
            ),
          ),
          const SizedBox(width: 8),
          Text(
            l10n.ideMapMeasureLoading,
            style: Theme.of(
              context,
            ).textTheme.labelSmall?.copyWith(color: tokens.inkSecondary),
          ),
        ],
      );
    } else if (_measureError != null) {
      body = Text(
        _measureError!,
        style: Theme.of(
          context,
        ).textTheme.labelSmall?.copyWith(color: tokens.semanticError),
      );
    } else if (_measureResult != null) {
      final res = _measureResult!;
      final straight = res.straight;
      final route = res.route;
      body = Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Text(
            '${fromNode.name} → ${toNode.name}',
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
              fontWeight: FontWeight.w600,
              color: tokens.inkPrimary,
            ),
          ),
          const SizedBox(height: 6),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              YggPill(
                label: l10n.ideMapMeasureStraight,
                foreground: tokens.semanticInfo,
                background: tokens.semanticInfo.withValues(alpha: 0.12),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  !res.sameSpace
                      ? l10n.ideMapMeasureCrossSpace
                      : (straight?.summary ?? l10n.ideMapCoordUnset),
                  style: Theme.of(
                    context,
                  ).textTheme.labelSmall?.copyWith(color: tokens.inkPrimary),
                ),
              ),
            ],
          ),
          const SizedBox(height: 5),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              YggPill(
                label: l10n.ideMapMeasureRoute,
                foreground: tokens.semanticWarning,
                background: tokens.semanticWarningSoft,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      route.reachable
                          ? (route.measured &&
                                    route.physicalDistanceText != null &&
                                    route.effectiveDistanceText != null
                                ? l10n.ideMapMeasureDistancePair(
                                    route.physicalDistanceText!,
                                    route.effectiveDistanceText!,
                                  )
                                : route.summary)
                          : l10n.ideMapMeasureUnreachable,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkPrimary,
                      ),
                    ),
                    if (route.via.isNotEmpty) ...<Widget>[
                      const SizedBox(height: 2),
                      Text(
                        l10n.ideMapMeasureVia(
                          route.via
                              .map((id) => wm.nodeById(id)?.name ?? id)
                              .join(' → '),
                        ),
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: tokens.inkSecondary,
                          fontSize: 11,
                        ),
                      ),
                    ],
                    if (route.travelTimes.isNotEmpty) ...<Widget>[
                      const SizedBox(height: 2),
                      Text(
                        route.travelTimes.map((t) => t.text).join(' · '),
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: tokens.inkSecondary,
                          fontSize: 11,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ],
      );
    } else {
      body = const SizedBox.shrink();
    }

    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 420),
      child: Container(
        key: const Key('ide-map-measure-card'),
        padding: const EdgeInsets.fromLTRB(12, 8, 8, 10),
        decoration: BoxDecoration(
          color: tokens.surface.withValues(alpha: 0.96),
          borderRadius: BorderRadius.circular(YggRadii.md),
          border: Border.all(color: tokens.borderSubtle),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Row(
              children: <Widget>[
                Icon(YggIcons.ruler, size: 13.5, color: tokens.inkSecondary),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    l10n.ideMapMeasureTitle,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      fontWeight: FontWeight.w600,
                      color: tokens.inkPrimary,
                    ),
                  ),
                ),
                YggChromeIconButton(
                  key: const Key('ide-map-measure-clear-btn'),
                  icon: YggIcons.close,
                  tooltip: l10n.ideMapMeasureClear,
                  size: 22,
                  iconSize: 13,
                  onPressed: () => setState(() {
                    _measureFromId = null;
                    _measureToId = null;
                    _measureResult = null;
                    _measureError = null;
                  }),
                ),
              ],
            ),
            const SizedBox(height: 4),
            body,
          ],
        ),
      ),
    );
  }

  Widget _buildDetailsPanel(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required IdeWorldMapNode node,
    required WorldMapNodeAggregation? aggregation,
    required bool compact,
  }) {
    final wm = widget.worldMap;
    final canTravelPlay =
        widget.onPlayTravelTo != null && _isReachablePlayTarget(node);
    final isVisited =
        widget.visitedLocations != null &&
        widget.visitedLocations!.contains(node.id);
    final directChars =
        aggregation?.directCharacters ?? const <WorldMapAggregatedCharacter>[];
    final subChars =
        aggregation?.subCharacters ?? const <WorldMapAggregatedCharacter>[];
    final directEvents =
        aggregation?.directEvents ?? const <WorldMapAggregatedEvent>[];
    final subEvents =
        aggregation?.subEvents ?? const <WorldMapAggregatedEvent>[];
    final childNodes = node.childrenIds
        .map(wm.nodeById)
        .whereType<IdeWorldMapNode>()
        .toList();

    final effectivePositioned =
        node.positioned || _optimisticOffsets.containsKey(node.id);
    final effectiveOffset = _effectiveOffsetFor(node);
    final effectiveGlobalCoord = _effectiveGlobalCoordFor(node);

    return ListView(
      key: const Key('ide-map-details-panel'),
      padding: EdgeInsets.all(compact ? 10 : 14),
      children: <Widget>[
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    node.name,
                    key: const Key('ide-map-detail-title'),
                    style: Theme.of(context).textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w600,
                      color: tokens.inkPrimary,
                    ),
                  ),
                  if (node.type.isNotEmpty || node.id != node.name)
                    Text(
                      <String>[
                        if (node.type.isNotEmpty) node.type,
                        if (node.id != node.name) node.id,
                      ].join(' · '),
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkTertiary,
                      ),
                    ),
                ],
              ),
            ),
            YggChromeIconButton(
              icon: YggIcons.close,
              tooltip: l10n.ideMapDetailsCollapse,
              size: 24,
              iconSize: 13.5,
              onPressed: () => setState(() => _showDetails = false),
            ),
          ],
        ),
        const SizedBox(height: 6),
        Wrap(
          spacing: 5,
          runSpacing: 4,
          children: <Widget>[
            YggPill(
              label: effectivePositioned
                  ? l10n.ideMapPositionedBadge
                  : l10n.ideMapAutoLayoutBadge,
              foreground: tokens.inkSecondary,
              background: tokens.surfaceSubtle,
            ),
            if (node.independent)
              YggPill(
                label: l10n.ideMapIndependentBadge,
                foreground: tokens.semanticInfo,
                background: tokens.semanticInfo.withValues(alpha: 0.12),
              ),
            if (node.missingParentCoord)
              YggPill(
                label: l10n.ideMapMissingParentBadge,
                foreground: tokens.semanticWarning,
                background: tokens.semanticWarningSoft,
              ),
            if (_resolvedNovelLocationId == node.id)
              YggPill(
                label: l10n.ideMapActiveNovelBadge,
                foreground: tokens.semanticWarning,
                background: tokens.semanticWarningSoft,
              ),
            if (_resolvedPlayLocationId == node.id)
              YggPill(
                label: l10n.ideMapActivePlayBadge,
                foreground: tokens.semanticSuccess,
                background: tokens.semanticSuccess.withValues(alpha: 0.12),
              ),
            if (isVisited)
              YggPill(
                label: l10n.ideMapVisitedBadge,
                foreground: tokens.inkPrimary,
                background: tokens.surfaceSubtle,
              ),
          ],
        ),
        if (node.summary.isNotEmpty) ...<Widget>[
          const SizedBox(height: 8),
          Text(
            node.summary,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
              color: tokens.inkSecondary,
              height: 1.5,
            ),
          ),
        ],
        const SizedBox(height: 10),
        // 动作按钮组（无边框平面风格）
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: <Widget>[
            if (node.childrenIds.isNotEmpty || node.independent)
              _DetailFlatAction(
                btnKey: const Key('ide-map-enter-sublevel-btn'),
                icon: YggIcons.chevronRight,
                label: l10n.ideMapEnterSublevel,
                onTap: () => _drillIntoNode(node),
              ),
            if (node.file.isNotEmpty)
              _DetailFlatAction(
                btnKey: const Key('ide-map-open-source-btn'),
                icon: YggIcons.fileCode,
                label: l10n.ideVisOpenSource,
                onTap: () => widget.onOpenSource(node.file, node.line),
              ),
            if (widget.onSetNovelChapterLocation != null)
              Tooltip(
                message: widget.hasActiveNovelChapter
                    ? l10n.ideMapSetNovelLocation
                    : l10n.ideMapSetNovelLocationNotice,
                child: _DetailFlatAction(
                  btnKey: const Key('ide-map-set-novel-loc-btn'),
                  icon: YggIcons.pinLocation,
                  label: l10n.ideMapSetNovelLocation,
                  onTap: widget.hasActiveNovelChapter
                      ? () async {
                          final ok = await widget.onSetNovelChapterLocation!(
                            node.id,
                          );
                          if (ok && context.mounted) {
                            ScaffoldMessenger.of(context)
                              ..hideCurrentSnackBar()
                              ..showSnackBar(
                                SnackBar(
                                  content: Text(
                                    l10n.ideMapSetNovelLocationToast(node.name),
                                  ),
                                ),
                              );
                          }
                        }
                      : null,
                ),
              ),
            if (canTravelPlay)
              _DetailFlatAction(
                btnKey: const Key('ide-map-travel-here-btn'),
                icon: YggIcons.travelTo,
                label: l10n.ideMapTravelHere,
                emphasized: true,
                onTap: () {
                  final cmd = l10n.ideMapTravelCommand(node.name);
                  widget.onPlayTravelTo!(node.id, cmd);
                  ScaffoldMessenger.of(context)
                    ..hideCurrentSnackBar()
                    ..showSnackBar(
                      SnackBar(
                        content: Text(l10n.ideMapTravelPrefilledToast(cmd)),
                      ),
                    );
                },
              ),
          ],
        ),
        const SizedBox(height: 12),
        // 空间坐标段（编辑态下嵌入轻量三维坐标 X/Y/Z 表单，浏览态保持清爽）
        _DetailSectionLabel(text: l10n.ideMapSectionCoords),
        Container(
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: tokens.surfaceSubtle,
            borderRadius: BorderRadius.circular(YggRadii.sm),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              if (effectivePositioned && effectiveOffset != null) ...<Widget>[
                Text(
                  l10n.ideMapCoordOffset(_formatCoordList(effectiveOffset)),
                  style: Theme.of(
                    context,
                  ).textTheme.labelSmall?.copyWith(color: tokens.inkPrimary),
                ),
                if (effectiveGlobalCoord != null) ...<Widget>[
                  const SizedBox(height: 2),
                  Text(
                    l10n.ideMapCoordGlobal(
                      _formatCoordList(effectiveGlobalCoord),
                    ),
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                  ),
                ],
              ] else
                Text(
                  l10n.ideMapCoordUnset,
                  style: Theme.of(
                    context,
                  ).textTheme.labelSmall?.copyWith(color: tokens.inkTertiary),
                ),
              if (_editMode) ...<Widget>[
                const SizedBox(height: 8),
                Divider(height: 1, thickness: 1, color: tokens.borderSubtle),
                const SizedBox(height: 8),
                _buildCoordEditorForm(context, l10n, tokens, node: node),
              ],
            ],
          ),
        ),
        const SizedBox(height: 12),
        // 焦点空间切片概览
        _DetailSectionLabel(text: l10n.ideMapSectionSlice),
        if (_sliceLoading && _sliceResult?.focusId != node.id)
          Text(
            l10n.ideMapSliceLoading,
            style: Theme.of(
              context,
            ).textTheme.labelSmall?.copyWith(color: tokens.inkTertiary),
          )
        else if (_sliceResult != null &&
            _sliceResult!.focusId == node.id &&
            (_sliceResult!.nearby.isNotEmpty ||
                _sliceResult!.locationChain.isNotEmpty))
          Container(
            key: const Key('ide-map-slice-box'),
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: tokens.surfaceSubtle,
              borderRadius: BorderRadius.circular(YggRadii.sm),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                if (_sliceResult!.locationChain.isNotEmpty)
                  Text(
                    _sliceResult!.locationChain,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                for (final line in _sliceResult!.nearby) ...<Widget>[
                  const SizedBox(height: 3),
                  Text(
                    line,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                  ),
                ],
              ],
            ),
          )
        else
          Text(
            l10n.ideMapSliceEmpty,
            style: Theme.of(
              context,
            ).textTheme.labelSmall?.copyWith(color: tokens.inkTertiary),
          ),
        // 本地角色与下级聚合角色
        if (directChars.isNotEmpty) ...<Widget>[
          const SizedBox(height: 12),
          _DetailSectionLabel(
            text: l10n.ideMapSectionDirectChars(directChars.length),
          ),
          for (final item in directChars)
            _DetailListItem(
              icon: YggIcons.character,
              title: item.character.displayName,
              badge: widget.activePlayPresentIds.contains(item.character.id)
                  ? l10n.ideMapPresentHereTag
                  : null,
              onTap: item.character.file.isNotEmpty
                  ? () => widget.onOpenSource(
                      item.character.file,
                      item.character.line,
                    )
                  : null,
            ),
        ],
        if (subChars.isNotEmpty) ...<Widget>[
          const SizedBox(height: 12),
          _DetailSectionLabel(
            text: l10n.ideMapSectionSubChars(subChars.length),
          ),
          for (final item in subChars)
            _DetailListItem(
              itemKey: Key(
                'ide-map-sub-char-${item.character.id}-${item.locationId}',
              ),
              icon: YggIcons.characters,
              title: item.character.displayName,
              subtitle: l10n.ideMapFromChildTag(item.locationName),
              badge: widget.activePlayPresentIds.contains(item.character.id)
                  ? l10n.ideMapPresentHereTag
                  : null,
              onTap: () {
                final locNode = wm.nodeById(item.locationId);
                if (locNode != null) {
                  _navigateToNode(locNode);
                }
              },
            ),
        ],
        // 本地事件与下级聚合事件
        if (directEvents.isNotEmpty) ...<Widget>[
          const SizedBox(height: 12),
          _DetailSectionLabel(
            text: l10n.ideMapSectionDirectEvents(directEvents.length),
          ),
          for (final item in directEvents)
            _DetailListItem(
              icon: YggIcons.event,
              title: item.event.title,
              subtitle: item.event.earliest.isNotEmpty
                  ? item.event.earliest
                  : null,
              onTap: item.event.file.isNotEmpty
                  ? () => widget.onOpenSource(item.event.file, item.event.line)
                  : null,
            ),
        ],
        if (subEvents.isNotEmpty) ...<Widget>[
          const SizedBox(height: 12),
          _DetailSectionLabel(
            text: l10n.ideMapSectionSubEvents(subEvents.length),
          ),
          for (final item in subEvents)
            _DetailListItem(
              itemKey: Key(
                'ide-map-sub-event-${item.event.id}-${item.locationId}',
              ),
              icon: YggIcons.event,
              title: item.event.title,
              subtitle: l10n.ideMapFromChildTag(item.locationName),
              onTap: () {
                final locNode = wm.nodeById(item.locationId);
                if (locNode != null) {
                  _navigateToNode(locNode);
                }
              },
            ),
        ],
        // 下级地点清单
        if (childNodes.isNotEmpty) ...<Widget>[
          const SizedBox(height: 12),
          _DetailSectionLabel(
            text: l10n.ideMapSectionSubLocations(childNodes.length),
          ),
          for (final child in childNodes)
            _DetailListItem(
              icon: child.independent
                  ? YggIcons.spacePartition
                  : YggIcons.location,
              title: child.name,
              subtitle: child.type.isNotEmpty ? child.type : null,
              onTap: () => _navigateToNode(child),
            ),
        ],
      ],
    );
  }

  Widget _buildTimelineFloatingBar(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    List<IdeWorldMapTimelinePoint> points,
  ) {
    final safeIdx = _timelineIndex.clamp(0, points.length - 1);
    final activePoint = points[safeIdx];

    return Container(
      key: const Key('ide-map-timeline-floating-bar'),
      constraints: const BoxConstraints(minHeight: 36),
      padding: const EdgeInsets.symmetric(horizontal: 12),
      decoration: BoxDecoration(
        color: tokens.surface.withValues(alpha: 0.90),
        border: Border.all(color: tokens.borderSubtle),
        borderRadius: BorderRadius.circular(24),
      ),
      child: Row(
        mainAxisSize: points.length > 1 ? MainAxisSize.max : MainAxisSize.min,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: <Widget>[
          if (points.length > 1) ...<Widget>[
            Expanded(
              child: SizedBox(
                height: 34,
                child: SliderTheme(
                  data: SliderTheme.of(context).copyWith(
                    trackHeight: 2.5,
                    thumbShape: const RoundSliderThumbShape(
                      enabledThumbRadius: 6,
                    ),
                    overlayShape: const RoundSliderOverlayShape(
                      overlayRadius: 12,
                    ),
                    activeTrackColor: tokens.accentPrimary,
                    inactiveTrackColor: tokens.borderStrong,
                    thumbColor: tokens.accentPrimary,
                  ),
                  child: Slider(
                    key: const Key('ide-map-timeline-slider'),
                    max: (points.length - 1).toDouble(),
                    divisions: points.length - 1,
                    value: safeIdx.toDouble(),
                    onChanged: (value) =>
                        setState(() => _timelineIndex = value.round()),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 6),
          ],
          Flexible(
            child: Text(
              l10n.ideMapTimelinePointLabel(
                activePoint.label,
                activePoint.eventCount,
              ),
              key: const Key('ide-map-timeline-label'),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: tokens.inkPrimary,
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildCoordEditorForm(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required IdeWorldMapNode node,
  }) {
    final monoStyle = yggMonoTextStyle(
      base: Theme.of(context).textTheme.bodySmall,
      platform: Theme.of(context).platform,
      fontSize: 11.5,
      color: tokens.inkPrimary,
    );
    final border = OutlineInputBorder(
      borderRadius: BorderRadius.circular(YggRadii.sm),
      borderSide: BorderSide(color: tokens.borderSubtle),
    );
    final focusedBorder = OutlineInputBorder(
      borderRadius: BorderRadius.circular(YggRadii.sm),
      borderSide: BorderSide(color: tokens.accentPrimary, width: 1.2),
    );

    Widget buildAxisField({
      required Key fieldKey,
      required String label,
      required TextEditingController controller,
    }) {
      return Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                fontSize: 10.5,
                color: tokens.inkTertiary,
                fontWeight: FontWeight.w500,
              ),
            ),
            const SizedBox(height: 3),
            TextField(
              key: fieldKey,
              controller: controller,
              enabled: !_savingCoord,
              maxLines: 1,
              textInputAction: TextInputAction.done,
              style: monoStyle,
              onChanged: (_) {
                if (_coordEditorError != null) {
                  setState(() => _coordEditorError = null);
                }
              },
              onSubmitted: (_) => unawaited(_commitManualCoordinate(node)),
              decoration: InputDecoration(
                isDense: true,
                filled: true,
                fillColor: tokens.canvas,
                contentPadding: const EdgeInsets.symmetric(
                  horizontal: 6,
                  vertical: 6,
                ),
                border: border,
                enabledBorder: border,
                focusedBorder: focusedBorder,
              ),
            ),
          ],
        ),
      );
    }

    final hintText = widget.worldMap.spatial != null
        ? l10n.ideMapCoordInputHint
        : l10n.ideMapCoordInputNumericHint;

    return Column(
      key: const Key('ide-map-coord-editor'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            buildAxisField(
              fieldKey: const Key('ide-map-coord-input-x'),
              label: l10n.ideMapCoordAxisX,
              controller: _coordXCtrl,
            ),
            const SizedBox(width: 6),
            buildAxisField(
              fieldKey: const Key('ide-map-coord-input-y'),
              label: l10n.ideMapCoordAxisY,
              controller: _coordYCtrl,
            ),
            const SizedBox(width: 6),
            buildAxisField(
              fieldKey: const Key('ide-map-coord-input-z'),
              label: l10n.ideMapCoordAxisZ,
              controller: _coordZCtrl,
            ),
          ],
        ),
        const SizedBox(height: 7),
        Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: <Widget>[
            Expanded(
              child: Text(
                hintText,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: 10.5,
                  color: tokens.inkTertiary,
                  height: 1.3,
                ),
              ),
            ),
            const SizedBox(width: 8),
            Material(
              color: _savingCoord
                  ? tokens.surfaceElevated
                  : tokens.accentPrimary,
              borderRadius: BorderRadius.circular(YggRadii.sm),
              child: InkWell(
                key: const Key('ide-map-coord-apply-btn'),
                borderRadius: BorderRadius.circular(YggRadii.sm),
                onTap: _savingCoord
                    ? null
                    : () => unawaited(_commitManualCoordinate(node)),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 9,
                    vertical: 5,
                  ),
                  child: Text(
                    l10n.ideMapCoordApplyBtn,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      fontSize: 11,
                      fontWeight: FontWeight.w500,
                      color: _savingCoord
                          ? tokens.inkTertiary
                          : Theme.of(context).colorScheme.onPrimary,
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
        if (_coordEditorError != null &&
            _coordEditorError!.isNotEmpty) ...<Widget>[
          const SizedBox(height: 5),
          Text(
            _coordEditorError!,
            key: const Key('ide-map-coord-error'),
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              fontSize: 11,
              color: tokens.semanticError,
              height: 1.35,
            ),
          ),
        ],
      ],
    );
  }
}

class _MapLocationNode extends StatefulWidget {
  const _MapLocationNode({
    required this.nodeKey,
    required this.markerKey,
    required this.badgeKey,
    required this.name,
    required this.tooltip,
    required this.shape,
    required this.hasChildren,
    required this.isAutoLayout,
    required this.isPrimaryHub,
    required this.isQuietLeaf,
    required this.isSelected,
    required this.isHoveredExternal,
    required this.isPlayLocation,
    required this.isNovelLocation,
    required this.isTimeHot,
    required this.isMeasureEndpoint,
    required this.isMeasureVia,
    required this.activityCount,
    required this.markerSize,
    required this.visualScale,
    required this.showLabel,
    required this.editMode,
    required this.onTap,
    this.onHoverChanged,
    this.onPanStart,
    this.onPanUpdate,
    this.onPanEnd,
    this.onPanCancel,
  });

  final Key nodeKey;
  final Key markerKey;
  final Key badgeKey;
  final String name;
  final String tooltip;
  final WorldMapNodeShape shape;
  final bool hasChildren;
  final bool isAutoLayout;
  final bool isPrimaryHub;
  final bool isQuietLeaf;
  final bool isSelected;
  final bool isHoveredExternal;
  final bool isPlayLocation;
  final bool isNovelLocation;
  final bool isTimeHot;
  final bool isMeasureEndpoint;
  final bool isMeasureVia;
  final int activityCount;
  final double markerSize;
  final double visualScale;
  final bool showLabel;
  final bool editMode;
  final VoidCallback onTap;
  final ValueChanged<bool>? onHoverChanged;
  final GestureDragStartCallback? onPanStart;
  final GestureDragUpdateCallback? onPanUpdate;
  final GestureDragEndCallback? onPanEnd;
  final GestureDragCancelCallback? onPanCancel;

  @override
  State<_MapLocationNode> createState() => _MapLocationNodeState();
}

class _MapLocationNodeState extends State<_MapLocationNode> {
  bool _hovered = false;

  void _setHovered(bool value) {
    if (_hovered != value) {
      setState(() => _hovered = value);
    }
    widget.onHoverChanged?.call(value);
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final hovered = _hovered || widget.isHoveredExternal;
    final emphasized =
        widget.isSelected ||
        hovered ||
        widget.isPlayLocation ||
        widget.isNovelLocation ||
        widget.isMeasureEndpoint ||
        widget.isMeasureVia ||
        widget.isTimeHot;
    final labelColor = widget.isPlayLocation
        ? tokens.semanticSuccess
        : (widget.isNovelLocation ||
              widget.isMeasureEndpoint ||
              widget.isMeasureVia ||
              widget.isTimeHot)
        ? tokens.semanticWarning
        : (widget.isQuietLeaf && !emphasized)
        ? tokens.inkSecondary
        : tokens.inkPrimary;
    final double fontSize;
    final FontWeight fontWeight;
    final double bgAlpha;
    final double padH;
    final Border? pillBorder;
    if (widget.isPrimaryHub) {
      fontSize = 13.5;
      fontWeight = FontWeight.w700;
      bgAlpha = 0.92;
      padH = 6.0;
      pillBorder = Border.all(
        color: widget.isSelected
            ? tokens.accentPrimary.withValues(alpha: 0.55)
            : tokens.borderSubtle,
        width: 0.8,
      );
    } else if (widget.isQuietLeaf || widget.isAutoLayout) {
      fontSize = 11.5;
      fontWeight = emphasized ? FontWeight.w600 : FontWeight.w500;
      bgAlpha = hovered || widget.isSelected ? 0.92 : 0.80;
      padH = 4.0;
      pillBorder = (hovered || widget.isSelected)
          ? Border.all(color: tokens.borderSubtle, width: 0.7)
          : null;
    } else {
      fontSize = 12.0;
      fontWeight = emphasized ? FontWeight.w600 : FontWeight.w500;
      bgAlpha = hovered || widget.isSelected ? 0.92 : 0.84;
      padH = 5.0;
      pillBorder = (hovered || widget.isSelected)
          ? Border.all(color: tokens.borderSubtle, width: 0.7)
          : null;
    }

    final node = MouseRegion(
      cursor: widget.editMode
          ? SystemMouseCursors.grab
          : SystemMouseCursors.click,
      onEnter: (_) => _setHovered(true),
      onExit: (_) => _setHovered(false),
      child: GestureDetector(
        key: widget.nodeKey,
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        onPanStart: widget.onPanStart,
        onPanUpdate: widget.onPanUpdate,
        onPanEnd: widget.onPanEnd,
        onPanCancel: widget.onPanCancel,
        child: Tooltip(
          message: widget.tooltip,
          waitDuration: const Duration(milliseconds: 300),
          child: ConstrainedBox(
            constraints: const BoxConstraints(
              minWidth: 44,
              minHeight: 36,
              maxWidth: 116,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.center,
              children: <Widget>[
                SizedBox(
                  width: widget.markerSize,
                  height: widget.markerSize,
                  child: Stack(
                    clipBehavior: Clip.none,
                    alignment: Alignment.center,
                    children: <Widget>[
                      WorldMapNodeMarker(
                        key: widget.markerKey,
                        shape: widget.shape,
                        hasChildren: widget.hasChildren,
                        isAutoLayout: widget.isAutoLayout,
                        isQuietLeaf: widget.isQuietLeaf,
                        isSelected: widget.isSelected,
                        isHovered: hovered,
                        isPlayLocation: widget.isPlayLocation,
                        isNovelLocation: widget.isNovelLocation,
                        isTimeHot: widget.isTimeHot,
                        isMeasureEndpoint: widget.isMeasureEndpoint,
                        isMeasureVia: widget.isMeasureVia,
                        markerSize: widget.markerSize,
                      ),
                      if (widget.activityCount > 0)
                        Positioned(
                          top: -1,
                          right: -4,
                          child: Container(
                            key: widget.badgeKey,
                            constraints: const BoxConstraints(
                              minWidth: 16,
                              minHeight: 16,
                            ),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 4,
                              vertical: 0.5,
                            ),
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: widget.isSelected
                                  ? tokens.accentPrimary
                                  : tokens.surfaceElevated,
                              borderRadius: BorderRadius.circular(
                                YggRadii.pill,
                              ),
                              border: Border.all(
                                color: tokens.canvas,
                                width: 1.5,
                              ),
                            ),
                            child: Text(
                              widget.activityCount > 99
                                  ? '99+'
                                  : '${widget.activityCount}',
                              style: yggMonoTextStyle(
                                base: Theme.of(context).textTheme.labelSmall,
                                platform: Theme.of(context).platform,
                                fontSize: 10,
                                height: 1.1,
                                fontWeight: FontWeight.w600,
                                color: widget.isSelected
                                    ? Theme.of(context).colorScheme.onPrimary
                                    : tokens.inkSecondary,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                if (widget.showLabel) ...<Widget>[
                  const SizedBox(height: 1),
                  Container(
                    constraints: const BoxConstraints(maxWidth: 112),
                    padding: EdgeInsets.symmetric(
                      horizontal: padH,
                      vertical: 1.5,
                    ),
                    decoration: BoxDecoration(
                      color: tokens.canvas.withValues(alpha: bgAlpha),
                      borderRadius: BorderRadius.circular(4),
                      border: pillBorder,
                    ),
                    child: Text(
                      widget.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        fontSize: fontSize,
                        height: 1.2,
                        color: labelColor,
                        fontWeight: fontWeight,
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
    final scaled = (widget.visualScale - 1.0).abs() < 1e-4
        ? node
        : Transform(
            alignment: Alignment.topCenter,
            transform: Matrix4.translationValues(
              0.0,
              (widget.markerSize / 2.0) * (1.0 - widget.visualScale),
              0.0,
            )..scaleByDouble(widget.visualScale, widget.visualScale, 1.0, 1.0),
            child: node,
          );
    return Listener(
      // Flutter 会对已识别拖拽的 PointerCancelEvent 调用 onPanEnd，先清除预览以免写盘。
      onPointerCancel: (_) => widget.onPanCancel?.call(),
      child: scaled,
    );
  }
}

class _ExitAnchorChip extends StatelessWidget {
  const _ExitAnchorChip({
    required this.anchor,
    required this.l10n,
    required this.onTap,
  });

  final WorldMapExitAnchor anchor;
  final AppLocalizations l10n;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final accent = anchor.crossSpace
        ? tokens.semanticInfo
        : tokens.inkSecondary;
    final tooltipParts = <String>[
      l10n.ideMapExitToLabel(anchor.targetNodeName),
      if (anchor.crossSpace) l10n.ideMapCrossSpaceTag,
      if (anchor.method != null && anchor.method!.isNotEmpty) anchor.method!,
      if (anchor.terrain != null && anchor.terrain!.isNotEmpty) anchor.terrain!,
      if (anchor.distanceText != null && anchor.distanceText!.isNotEmpty)
        anchor.distanceText!,
    ];

    return Tooltip(
      message: tooltipParts.join(' · '),
      waitDuration: const Duration(milliseconds: 300),
      child: Material(
        color: tokens.surface.withValues(alpha: 0.92),
        borderRadius: BorderRadius.circular(YggRadii.pill),
        child: InkWell(
          key: Key('ide-map-exit-${anchor.targetNodeId}'),
          borderRadius: BorderRadius.circular(YggRadii.pill),
          hoverColor: tokens.inkPrimary.withValues(alpha: 0.05),
          onTap: onTap,
          child: Container(
            height: 24,
            padding: const EdgeInsets.symmetric(horizontal: 8),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(YggRadii.pill),
              border: Border.all(
                color: anchor.crossSpace
                    ? tokens.semanticInfo.withValues(alpha: 0.45)
                    : tokens.borderSubtle,
              ),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(
                  anchor.crossSpace
                      ? YggIcons.spacePartition
                      : YggIcons.routePath,
                  size: 11.5,
                  color: accent,
                ),
                const SizedBox(width: 4),
                Flexible(
                  child: Text(
                    l10n.ideMapExitToLabel(anchor.targetNodeName),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      fontSize: 11,
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
                if (anchor.crossSpace) ...<Widget>[
                  const SizedBox(width: 4),
                  Text(
                    l10n.ideMapCrossSpaceTag,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      fontSize: 10,
                      color: tokens.semanticInfo,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _DetailFlatAction extends StatelessWidget {
  const _DetailFlatAction({
    required this.btnKey,
    required this.icon,
    required this.label,
    required this.onTap,
    this.emphasized = false,
  });

  final Key btnKey;
  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final bool emphasized;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final disabled = onTap == null;
    final bg = emphasized && !disabled
        ? tokens.accentPrimary
        : tokens.surfaceSubtle;
    final fg = emphasized && !disabled
        ? Theme.of(context).colorScheme.onPrimary
        : (disabled ? tokens.inkTertiary : tokens.inkPrimary);

    return Material(
      color: bg,
      borderRadius: BorderRadius.circular(YggRadii.sm),
      child: InkWell(
        key: btnKey,
        borderRadius: BorderRadius.circular(YggRadii.sm),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(icon, size: 13, color: fg),
              const SizedBox(width: 5),
              Text(
                label,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: 11.5,
                  color: fg,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _DetailSectionLabel extends StatelessWidget {
  const _DetailSectionLabel({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Padding(
      padding: const EdgeInsets.only(bottom: 5),
      child: Text(
        text,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          color: tokens.inkTertiary,
          fontSize: 11,
          fontWeight: FontWeight.w600,
          letterSpacing: 0.3,
        ),
      ),
    );
  }
}

class _DetailListItem extends StatelessWidget {
  const _DetailListItem({
    this.itemKey,
    required this.icon,
    required this.title,
    this.subtitle,
    this.badge,
    this.onTap,
  });

  final Key? itemKey;
  final IconData icon;
  final String title;
  final String? subtitle;
  final String? badge;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return InkWell(
      key: itemKey,
      borderRadius: BorderRadius.circular(YggRadii.sm),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 5),
        child: Row(
          children: <Widget>[
            Icon(icon, size: 13.5, color: tokens.inkSecondary),
            const SizedBox(width: 7),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      fontSize: 12.5,
                      color: tokens.inkPrimary,
                    ),
                  ),
                  if (subtitle != null && subtitle!.isNotEmpty)
                    Text(
                      subtitle!,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        fontSize: 10.5,
                        color: tokens.inkTertiary,
                      ),
                    ),
                ],
              ),
            ),
            if (badge != null) ...<Widget>[
              const SizedBox(width: 6),
              YggPill(
                label: badge!,
                foreground: tokens.semanticSuccess,
                background: tokens.semanticSuccess.withValues(alpha: 0.12),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _SpatialInitChoice {
  const _SpatialInitChoice({this.preset});

  /// `ancient` / `modern` / `scifi`，为 `null` 表示仅保存纯数字坐标。
  final String? preset;
}

class _InitSpatialConfigDialog extends StatefulWidget {
  const _InitSpatialConfigDialog();

  @override
  State<_InitSpatialConfigDialog> createState() =>
      _InitSpatialConfigDialogState();
}

class _InitSpatialConfigDialogState extends State<_InitSpatialConfigDialog> {
  String _selectedPreset = 'ancient';

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final presets = <({String id, String title, String desc})>[
      (
        id: 'ancient',
        title: l10n.ideMapPresetAncientTitle,
        desc: l10n.ideMapPresetAncientDesc,
      ),
      (
        id: 'modern',
        title: l10n.ideMapPresetModernTitle,
        desc: l10n.ideMapPresetModernDesc,
      ),
      (
        id: 'scifi',
        title: l10n.ideMapPresetScifiTitle,
        desc: l10n.ideMapPresetScifiDesc,
      ),
    ];

    return Dialog(
      key: const Key('ide-map-init-spatial-dialog'),
      backgroundColor: tokens.canvas,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(YggRadii.lg),
        side: BorderSide(color: tokens.borderSubtle),
      ),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 460),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Icon(YggIcons.worldMap, size: 18, color: tokens.inkPrimary),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      l10n.ideMapInitSpatialTitle,
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w600,
                        color: tokens.inkPrimary,
                      ),
                    ),
                  ),
                  YggChromeIconButton(
                    icon: YggIcons.close,
                    tooltip: l10n.commonCancel,
                    size: 26,
                    iconSize: 15,
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                l10n.ideMapInitSpatialBody,
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: tokens.inkSecondary,
                  height: 1.5,
                ),
              ),
              const SizedBox(height: 14),
              for (final preset in presets)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Material(
                    color: _selectedPreset == preset.id
                        ? tokens.accentPrimarySoft
                        : tokens.surface,
                    borderRadius: BorderRadius.circular(YggRadii.md),
                    child: InkWell(
                      key: Key('ide-map-preset-${preset.id}'),
                      borderRadius: BorderRadius.circular(YggRadii.md),
                      onTap: () => setState(() => _selectedPreset = preset.id),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 10,
                        ),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(YggRadii.md),
                          border: Border.all(
                            color: _selectedPreset == preset.id
                                ? tokens.accentPrimary
                                : tokens.borderSubtle,
                          ),
                        ),
                        child: Row(
                          children: <Widget>[
                            Icon(
                              _selectedPreset == preset.id
                                  ? YggIcons.success
                                  : YggIcons.worldMap,
                              size: 15,
                              color: _selectedPreset == preset.id
                                  ? tokens.accentPrimary
                                  : tokens.inkTertiary,
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: <Widget>[
                                  Text(
                                    preset.title,
                                    style: Theme.of(context).textTheme.bodySmall
                                        ?.copyWith(
                                          fontWeight: FontWeight.w600,
                                          color: tokens.inkPrimary,
                                        ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    preset.desc,
                                    style: Theme.of(context)
                                        .textTheme
                                        .labelSmall
                                        ?.copyWith(color: tokens.inkSecondary),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              const SizedBox(height: 8),
              Wrap(
                alignment: WrapAlignment.end,
                spacing: 8,
                runSpacing: 8,
                children: <Widget>[
                  TextButton(
                    key: const Key('ide-map-init-cancel-btn'),
                    onPressed: () => Navigator.of(context).pop(),
                    child: Text(l10n.commonCancel),
                  ),
                  TextButton(
                    key: const Key('ide-map-init-numeric-btn'),
                    onPressed: () => Navigator.of(
                      context,
                    ).pop(const _SpatialInitChoice(preset: null)),
                    child: Text(l10n.ideMapInitSpatialNumericOnly),
                  ),
                  FilledButton(
                    key: const Key('ide-map-init-confirm-btn'),
                    onPressed: () => Navigator.of(
                      context,
                    ).pop(_SpatialInitChoice(preset: _selectedPreset)),
                    child: Text(l10n.ideMapInitSpatialConfirm),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _OptimisticCoord {
  const _OptimisticCoord({
    required this.offset,
    required this.preSavePositioned,
    required this.preSaveOffset,
    this.formattedCoord,
    this.saveCompleted = false,
  });

  final List<double> offset;
  final bool preSavePositioned;
  final List<double>? preSaveOffset;
  final List<String>? formattedCoord;
  final bool saveCompleted;

  _OptimisticCoord copyWith({
    List<double>? offset,
    List<String>? formattedCoord,
    bool? saveCompleted,
  }) {
    return _OptimisticCoord(
      offset: offset ?? this.offset,
      preSavePositioned: preSavePositioned,
      preSaveOffset: preSaveOffset,
      formattedCoord: formattedCoord ?? this.formattedCoord,
      saveCompleted: saveCompleted ?? this.saveCompleted,
    );
  }
}

enum _BasemapFailureKind { missing, invalidYaml, unsafeSvg, decodeFailed }

class _BasemapLoadFailure {
  const _BasemapLoadFailure({
    required this.file,
    required this.kind,
    this.detail,
  });

  final String file;
  final _BasemapFailureKind kind;
  final String? detail;
}

class _BasemapOpacityMenuEntry extends PopupMenuEntry<String> {
  const _BasemapOpacityMenuEntry({
    required this.label,
    required this.initialOpacity,
    required this.onChanged,
  });

  final String label;
  final double initialOpacity;
  final ValueChanged<double> onChanged;

  @override
  double get height => 58;

  @override
  bool represents(String? value) => false;

  @override
  State<_BasemapOpacityMenuEntry> createState() =>
      _BasemapOpacityMenuEntryState();
}

class _BasemapOpacityMenuEntryState extends State<_BasemapOpacityMenuEntry> {
  late double _value;

  @override
  void initState() {
    super.initState();
    _value = widget.initialOpacity.clamp(0.2, 1.0);
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 6, 12, 4),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  widget.label,
                  style: Theme.of(
                    context,
                  ).textTheme.labelSmall?.copyWith(color: tokens.inkSecondary),
                ),
              ),
              Text(
                '${(_value * 100).round()}%',
                key: const Key('ide-map-basemap-opacity-pct'),
                style: yggMonoTextStyle(
                  base: Theme.of(context).textTheme.labelSmall,
                  platform: Theme.of(context).platform,
                  fontSize: 11,
                  color: tokens.inkPrimary,
                ),
              ),
            ],
          ),
          SliderTheme(
            data: SliderTheme.of(context).copyWith(
              trackHeight: 2.5,
              thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 6),
              overlayShape: const RoundSliderOverlayShape(overlayRadius: 12),
            ),
            child: Slider(
              key: const Key('ide-map-basemap-opacity-slider'),
              value: _value,
              min: 0.2,
              max: 1.0,
              divisions: 16,
              onChanged: (double next) {
                setState(() => _value = next);
                widget.onChanged(next);
              },
            ),
          ),
        ],
      ),
    );
  }
}

/// 绑定弹窗子树生命周期的独立位图句柄托管组件，确保退场动画结束后再释放 `ui.Image`。
class _OwnedBitmapLifecycleScope extends StatefulWidget {
  const _OwnedBitmapLifecycleScope({
    required this.bitmap,
    required this.onAttached,
    required this.child,
  });

  final ui.Image? bitmap;
  final VoidCallback onAttached;
  final Widget child;

  @override
  State<_OwnedBitmapLifecycleScope> createState() =>
      _OwnedBitmapLifecycleScopeState();
}

class _OwnedBitmapLifecycleScopeState
    extends State<_OwnedBitmapLifecycleScope> {
  @override
  void initState() {
    super.initState();
    widget.onAttached();
  }

  @override
  void dispose() {
    widget.bitmap?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
