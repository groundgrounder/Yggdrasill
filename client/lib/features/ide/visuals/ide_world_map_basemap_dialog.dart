import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../../bridge/ygg_bridge.dart';
import '../../../l10n/app_localizations.dart';
import '../../../models/ide_visual_models.dart';
import '../../../theme/ygg_controls.dart';
import '../../../theme/ygg_icons.dart';
import '../../../theme/ygg_tokens.dart';
import 'ide_world_map_svg.dart';

enum BasemapCalibrationMode { twoPoints, ruler, manual }

/// 底图校准弹窗确认输出。
@immutable
class IdeBasemapCalibrationResult {
  const IdeBasemapCalibrationResult({
    required this.mapFile,
    required this.boundsInput,
  });

  final String mapFile;
  final List<Object> boundsInput;
}

/// 选用当前项目 `地图/` 已有底图文件的轻弹窗。
class IdeWorldMapExistingBasemapDialog extends StatelessWidget {
  const IdeWorldMapExistingBasemapDialog({
    super.key,
    required this.mapFiles,
    this.currentMapFile,
  });

  final List<String> mapFiles;
  final String? currentMapFile;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return AlertDialog(
      key: const Key('ide-map-existing-basemap-dialog'),
      backgroundColor: tokens.surface,
      surfaceTintColor: Colors.transparent,
      title: Text(l10n.ideMapCalibExistingTitle),
      content: SizedBox(
        width: 380,
        child: mapFiles.isEmpty
            ? Padding(
                padding: const EdgeInsets.symmetric(vertical: 16),
                child: Text(
                  l10n.ideMapBasemapExistingEmpty,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: tokens.inkSecondary,
                  ),
                ),
              )
            : ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 280),
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: mapFiles.length,
                  separatorBuilder: (_, _) =>
                      Divider(height: 1, color: tokens.borderSubtle),
                  itemBuilder: (BuildContext ctx, int idx) {
                    final file = mapFiles[idx];
                    final selected = file == currentMapFile;
                    final isSvg = file.toLowerCase().endsWith('.svg');
                    return InkWell(
                      key: Key('ide-map-existing-item-$file'),
                      borderRadius: BorderRadius.circular(YggRadii.sm),
                      onTap: () => Navigator.of(ctx).pop(file),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 9,
                        ),
                        child: Row(
                          children: <Widget>[
                            Icon(
                              isSvg ? YggIcons.fileCode : YggIcons.exportPng,
                              size: 15,
                              color: selected
                                  ? tokens.accentPrimary
                                  : tokens.inkSecondary,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                file,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: yggMonoTextStyle(
                                  base: Theme.of(ctx).textTheme.bodySmall,
                                  platform: Theme.of(ctx).platform,
                                  color: selected
                                      ? tokens.accentPrimary
                                      : tokens.inkPrimary,
                                ),
                              ),
                            ),
                            if (selected)
                              Icon(
                                YggIcons.check,
                                size: 14,
                                color: tokens.accentPrimary,
                              ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.commonCancel),
        ),
      ],
    );
  }
}

/// 桌面端底图双点 / 标尺 / 手动范围校准弹窗。
class IdeWorldMapBasemapCalibrationDialog extends StatefulWidget {
  const IdeWorldMapBasemapCalibrationDialog({
    super.key,
    required this.mapFile,
    required this.svgDocument,
    required this.bitmapImage,
    required this.worldMap,
    required this.layerNodes,
    required this.gateway,
    this.existingBasemap,
    this.suggestedBoundsBase,
    this.initialMode = BasemapCalibrationMode.twoPoints,
  });

  final String mapFile;
  final SvgDocument? svgDocument;
  final ui.Image? bitmapImage;
  final IdeWorldMapModel worldMap;
  final List<IdeWorldMapNode> layerNodes;
  final YggEngineGateway gateway;
  final IdeWorldMapBasemapModel? existingBasemap;
  final List<double>? suggestedBoundsBase;
  final BasemapCalibrationMode initialMode;

  @override
  State<IdeWorldMapBasemapCalibrationDialog> createState() =>
      _IdeWorldMapBasemapCalibrationDialogState();
}

class _IdeWorldMapBasemapCalibrationDialogState
    extends State<IdeWorldMapBasemapCalibrationDialog> {
  static const String _customNodeId = '__custom__';

  late BasemapCalibrationMode _mode;

  // 两点校准状态
  Offset? _anchorAPx;
  Offset? _anchorBPx;
  int _activeAnchorSlot = 0;
  String _anchorANodeId = _customNodeId;
  String _anchorBNodeId = _customNodeId;
  final TextEditingController _anchorAXCtrl = TextEditingController();
  final TextEditingController _anchorAYCtrl = TextEditingController();
  final TextEditingController _anchorBXCtrl = TextEditingController();
  final TextEditingController _anchorBYCtrl = TextEditingController();

  // 标尺校准状态
  Offset? _rulerAPx;
  Offset? _rulerBPx;
  int _activeRulerSlot = 0;
  final TextEditingController _rulerDistCtrl = TextEditingController();
  final TextEditingController _rulerCenterXCtrl = TextEditingController(
    text: '0',
  );
  final TextEditingController _rulerCenterYCtrl = TextEditingController(
    text: '0',
  );

  // 手动范围状态
  final TextEditingController _westCtrl = TextEditingController();
  final TextEditingController _southCtrl = TextEditingController();
  final TextEditingController _eastCtrl = TextEditingController();
  final TextEditingController _northCtrl = TextEditingController();

  // 实时反算结果
  List<Object>? _computedBounds;
  List<String>? _computedBoundsLabels;
  String? _fitErrorLabel;
  String? _calibError;
  int _calibSeq = 0;

  double get _imageWidth {
    if (widget.svgDocument != null && widget.svgDocument!.viewBox.width > 0) {
      return widget.svgDocument!.viewBox.width;
    }
    if (widget.bitmapImage != null && widget.bitmapImage!.width > 0) {
      return widget.bitmapImage!.width.toDouble();
    }
    return 1000.0;
  }

  double get _imageHeight {
    if (widget.svgDocument != null && widget.svgDocument!.viewBox.height > 0) {
      return widget.svgDocument!.viewBox.height;
    }
    if (widget.bitmapImage != null && widget.bitmapImage!.height > 0) {
      return widget.bitmapImage!.height.toDouble();
    }
    return 600.0;
  }

  List<IdeWorldMapNode> get _positionedLayerNodes => widget.layerNodes
      .where((n) => n.positioned && n.offset != null && n.offset!.length >= 2)
      .toList();

  @override
  void initState() {
    super.initState();
    _mode = widget.initialMode;

    // 预填手动范围（优先既有有效底图范围，其次当前层建议范围）
    final existing = widget.existingBasemap;
    if (existing != null &&
        existing.valid &&
        existing.rawBounds != null &&
        existing.rawBounds!.length == 4) {
      _westCtrl.text = existing.rawBounds![0].toString();
      _southCtrl.text = existing.rawBounds![1].toString();
      _eastCtrl.text = existing.rawBounds![2].toString();
      _northCtrl.text = existing.rawBounds![3].toString();
    } else {
      final base =
          existing?.boundsBase ??
          widget.suggestedBoundsBase ??
          const <double>[-100, -100, 100, 100];
      if (base.length == 4) {
        _westCtrl.text = _formatBaseValue(base[0]);
        _southCtrl.text = _formatBaseValue(base[1]);
        _eastCtrl.text = _formatBaseValue(base[2]);
        _northCtrl.text = _formatBaseValue(base[3]);
      }
    }

    // 若当前层至少有 2 个已定位地点，默认绑定给锚点 1 / 锚点 2 方便直接点图校准
    final posNodes = _positionedLayerNodes;
    if (posNodes.isNotEmpty) {
      _selectAnchorNode(0, posNodes[0].id, notify: false);
    }
    if (posNodes.length >= 2) {
      _selectAnchorNode(1, posNodes[1].id, notify: false);
    }
  }

  @override
  void dispose() {
    _anchorAXCtrl.dispose();
    _anchorAYCtrl.dispose();
    _anchorBXCtrl.dispose();
    _anchorBYCtrl.dispose();
    _rulerDistCtrl.dispose();
    _rulerCenterXCtrl.dispose();
    _rulerCenterYCtrl.dispose();
    _westCtrl.dispose();
    _southCtrl.dispose();
    _eastCtrl.dispose();
    _northCtrl.dispose();
    super.dispose();
  }

  String _formatBaseValue(double value) {
    final spatial = widget.worldMap.spatial;
    if (spatial == null) {
      return _trimNumber(value);
    }
    final clean = value.abs() < 1e-9 ? 0.0 : value;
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
    return '${_trimNumber(clean / factor)}$unitName';
  }

  String _trimNumber(double v) {
    final clean = v.abs() < 1e-9 ? 0.0 : v;
    final rounded = double.parse(clean.toStringAsPrecision(5));
    if (rounded == rounded.roundToDouble()) {
      return rounded.round().toString();
    }
    return rounded.toString();
  }

  Map<String, Object?>? _spatialPayload() {
    final sp = widget.worldMap.spatial;
    if (sp == null) return null;
    return <String, Object?>{
      'baseUnit': sp.baseUnit,
      'units': sp.units,
      'timeBase': sp.timeBase,
      'rates': sp.rates,
      'defaultRate': sp.defaultRate,
      'terrainFactors': sp.terrainFactors,
    };
  }

  void _selectAnchorNode(int slot, String nodeId, {bool notify = true}) {
    final node = _positionedLayerNodes
        .where((n) => n.id == nodeId)
        .firstOrNull;
    void apply() {
      if (slot == 0) {
        _anchorANodeId = node != null ? node.id : _customNodeId;
        if (node != null && node.offset != null && node.offset!.length >= 2) {
          _anchorAXCtrl.text = _formatBaseValue(node.offset![0]);
          _anchorAYCtrl.text = _formatBaseValue(node.offset![1]);
        }
      } else {
        _anchorBNodeId = node != null ? node.id : _customNodeId;
        if (node != null && node.offset != null && node.offset!.length >= 2) {
          _anchorBXCtrl.text = _formatBaseValue(node.offset![0]);
          _anchorBYCtrl.text = _formatBaseValue(node.offset![1]);
        }
      }
    }

    if (notify) {
      setState(apply);
      unawaited(_recomputeCalibration());
    } else {
      apply();
    }
  }

  void _handlePreviewTap(Offset imagePx) {
    if (_mode == BasemapCalibrationMode.twoPoints) {
      setState(() {
        if (_activeAnchorSlot == 0) {
          _anchorAPx = imagePx;
          _activeAnchorSlot = 1;
        } else {
          _anchorBPx = imagePx;
          _activeAnchorSlot = 0;
        }
      });
      unawaited(_recomputeCalibration());
    } else if (_mode == BasemapCalibrationMode.ruler) {
      setState(() {
        if (_activeRulerSlot == 0) {
          _rulerAPx = imagePx;
          _activeRulerSlot = 1;
        } else {
          _rulerBPx = imagePx;
          _activeRulerSlot = 0;
        }
      });
      unawaited(_recomputeCalibration());
    }
  }

  Object _coordFieldValue(String raw) {
    final trimmed = raw.trim();
    final numVal = double.tryParse(trimmed);
    if (numVal != null && numVal.isFinite) return numVal;
    return trimmed;
  }

  Future<void> _recomputeCalibration() async {
    if (_mode == BasemapCalibrationMode.manual) {
      setState(() {
        _calibError = null;
      });
      return;
    }

    final seq = ++_calibSeq;
    Map<String, Object?> payload;

    if (_mode == BasemapCalibrationMode.twoPoints) {
      if (_anchorAPx == null || _anchorBPx == null) {
        setState(() {
          _computedBounds = null;
          _computedBoundsLabels = null;
          _fitErrorLabel = null;
          _calibError = null;
        });
        return;
      }
      final ax = _anchorAXCtrl.text.trim();
      final ay = _anchorAYCtrl.text.trim();
      final bx = _anchorBXCtrl.text.trim();
      final by = _anchorBYCtrl.text.trim();
      if (ax.isEmpty || ay.isEmpty || bx.isEmpty || by.isEmpty) {
        setState(() {
          _computedBounds = null;
          _computedBoundsLabels = null;
          _fitErrorLabel = null;
          _calibError = null;
        });
        return;
      }
      payload = <String, Object?>{
        'mode': 'two_points',
        'imageWidth': _imageWidth,
        'imageHeight': _imageHeight,
        'anchorA': <String, Object?>{
          'px': _anchorAPx!.dx,
          'py': _anchorAPx!.dy,
          'worldX': _coordFieldValue(ax),
          'worldY': _coordFieldValue(ay),
        },
        'anchorB': <String, Object?>{
          'px': _anchorBPx!.dx,
          'py': _anchorBPx!.dy,
          'worldX': _coordFieldValue(bx),
          'worldY': _coordFieldValue(by),
        },
        if (_spatialPayload() != null) 'spatial': _spatialPayload(),
      };
    } else {
      if (_rulerAPx == null || _rulerBPx == null) {
        setState(() {
          _computedBounds = null;
          _computedBoundsLabels = null;
          _fitErrorLabel = null;
          _calibError = null;
        });
        return;
      }
      final distText = _rulerDistCtrl.text.trim();
      if (distText.isEmpty) {
        setState(() {
          _computedBounds = null;
          _computedBoundsLabels = null;
          _fitErrorLabel = null;
          _calibError = null;
        });
        return;
      }
      payload = <String, Object?>{
        'mode': 'ruler',
        'imageWidth': _imageWidth,
        'imageHeight': _imageHeight,
        'pointA': <String, Object?>{'px': _rulerAPx!.dx, 'py': _rulerAPx!.dy},
        'pointB': <String, Object?>{'px': _rulerBPx!.dx, 'py': _rulerBPx!.dy},
        'knownDistance': _coordFieldValue(distText),
        'centerWorldX': _coordFieldValue(
          _rulerCenterXCtrl.text.trim().isEmpty
              ? '0'
              : _rulerCenterXCtrl.text.trim(),
        ),
        'centerWorldY': _coordFieldValue(
          _rulerCenterYCtrl.text.trim().isEmpty
              ? '0'
              : _rulerCenterYCtrl.text.trim(),
        ),
        if (_spatialPayload() != null) 'spatial': _spatialPayload(),
      };
    }

    try {
      final raw = await widget.gateway.ideCalibrateBasemapBounds(
        payloadJson: jsonEncode(payload),
      );
      if (!mounted || seq != _calibSeq) return;
      final map = jsonDecode(raw) as Map<String, dynamic>;
      if (map['ok'] != true) {
        setState(() {
          _computedBounds = null;
          _computedBoundsLabels = null;
          _fitErrorLabel = null;
          _calibError = (map['error'] ?? '').toString();
        });
        return;
      }

      final rawFormatted = map['boundsFormatted'] as List<dynamic>?;
      final rawBase = map['boundsBase'] as List<dynamic>?;
      final boundsForSave = rawBase != null && rawBase.length == 4
          ? rawBase.map((dynamic e) => (e as num).toDouble() as Object).toList()
          : (rawFormatted != null && rawFormatted.length == 4
                ? rawFormatted.map((dynamic e) => e as Object).toList()
                : null);
      final labels = rawFormatted != null && rawFormatted.length == 4
          ? rawFormatted.map((dynamic e) => e.toString()).toList()
          : boundsForSave
                ?.map((Object e) => _trimNumber((e as num).toDouble()))
                .toList();

      final maxErrText = map['maxErrorText']?.toString();
      final maxErrBase = (map['maxErrorBase'] as num?)?.toDouble();
      final String? errLabel;
      if (maxErrText != null && maxErrText.isNotEmpty) {
        errLabel = maxErrText;
      } else if (maxErrBase != null && maxErrBase.isFinite) {
        errLabel = _trimNumber(maxErrBase);
      } else {
        errLabel = null;
      }

      setState(() {
        _computedBounds = boundsForSave;
        _computedBoundsLabels = labels;
        _fitErrorLabel = errLabel;
        _calibError = null;
        if (labels != null && labels.length == 4) {
          _westCtrl.text = labels[0];
          _southCtrl.text = labels[1];
          _eastCtrl.text = labels[2];
          _northCtrl.text = labels[3];
        }
      });
    } catch (err) {
      if (!mounted || seq != _calibSeq) return;
      setState(() {
        _computedBounds = null;
        _computedBoundsLabels = null;
        _fitErrorLabel = null;
        _calibError = err.toString();
      });
    }
  }

  void _handleSave() {
    final l10n = AppLocalizations.of(context)!;
    if (_mode == BasemapCalibrationMode.manual) {
      final w = _westCtrl.text.trim();
      final s = _southCtrl.text.trim();
      final e = _eastCtrl.text.trim();
      final n = _northCtrl.text.trim();
      if (w.isEmpty || s.isEmpty || e.isEmpty || n.isEmpty) {
        setState(() => _calibError = l10n.ideMapCalibInvalidBounds);
        return;
      }
      final wNum = double.tryParse(w);
      final sNum = double.tryParse(s);
      final eNum = double.tryParse(e);
      final nNum = double.tryParse(n);
      if (wNum != null &&
          eNum != null &&
          sNum != null &&
          nNum != null &&
          !(wNum < eNum && sNum < nNum)) {
        setState(() => _calibError = l10n.ideMapCalibInvalidBounds);
        return;
      }
      Navigator.of(context).pop(
        IdeBasemapCalibrationResult(
          mapFile: widget.mapFile,
          boundsInput: <Object>[
            _coordFieldValue(w),
            _coordFieldValue(s),
            _coordFieldValue(e),
            _coordFieldValue(n),
          ],
        ),
      );
      return;
    }

    if (_computedBounds == null || _computedBounds!.length != 4) {
      setState(() {
        _calibError = _mode == BasemapCalibrationMode.twoPoints
            ? l10n.ideMapCalibNeedTwoPoints
            : l10n.ideMapCalibNeedRuler;
      });
      return;
    }
    Navigator.of(context).pop(
      IdeBasemapCalibrationResult(
        mapFile: widget.mapFile,
        boundsInput: _computedBounds!,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final palette = SvgThemePalette.fromTokens(tokens, isDark: isDark);

    return Dialog(
      key: const Key('ide-map-calibration-dialog'),
      backgroundColor: tokens.surface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(YggRadii.md),
        side: BorderSide(color: tokens.borderSubtle),
      ),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 840, maxHeight: 620),
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              // 顶部标题与三模式分段条
              Row(
                children: <Widget>[
                  Icon(YggIcons.basemap, size: 17, color: tokens.inkPrimary),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        Text(
                          l10n.ideMapCalibTitle,
                          style: Theme.of(context).textTheme.titleMedium
                              ?.copyWith(
                                color: tokens.inkPrimary,
                                fontWeight: FontWeight.w600,
                              ),
                        ),
                        Text(
                          l10n.ideMapCalibFileLabel(widget.mapFile),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(color: tokens.inkSecondary),
                        ),
                      ],
                    ),
                  ),
                  YggSegmentedControl<BasemapCalibrationMode>(
                    compact: true,
                    value: _mode,
                    onChanged: (BasemapCalibrationMode next) {
                      setState(() {
                        _mode = next;
                        _calibError = null;
                      });
                      unawaited(_recomputeCalibration());
                    },
                    options: <YggSegmentedOption<BasemapCalibrationMode>>[
                      YggSegmentedOption<BasemapCalibrationMode>(
                        value: BasemapCalibrationMode.twoPoints,
                        label: l10n.ideMapCalibModeTwoPoints,
                        itemKey: const Key('ide-map-calib-mode-two-points'),
                      ),
                      YggSegmentedOption<BasemapCalibrationMode>(
                        value: BasemapCalibrationMode.ruler,
                        label: l10n.ideMapCalibModeRuler,
                        itemKey: const Key('ide-map-calib-mode-ruler'),
                      ),
                      YggSegmentedOption<BasemapCalibrationMode>(
                        value: BasemapCalibrationMode.manual,
                        label: l10n.ideMapCalibModeManual,
                        itemKey: const Key('ide-map-calib-mode-manual'),
                      ),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 14),
              Expanded(
                child: LayoutBuilder(
                  builder: (BuildContext ctx, BoxConstraints box) {
                    final wide = box.maxWidth >= 560;
                    final preview = _buildInteractivePreview(
                      ctx,
                      l10n,
                      tokens,
                      palette,
                    );
                    final controls = SingleChildScrollView(
                      child: _buildModeControls(ctx, l10n, tokens),
                    );
                    if (wide) {
                      return Row(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          Expanded(flex: 6, child: preview),
                          const SizedBox(width: 16),
                          SizedBox(width: 280, child: controls),
                        ],
                      );
                    }
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        SizedBox(height: 200, child: preview),
                        const SizedBox(height: 12),
                        Expanded(child: controls),
                      ],
                    );
                  },
                ),
              ),
              const SizedBox(height: 12),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: <Widget>[
                  TextButton(
                    key: const Key('ide-map-calib-cancel'),
                    onPressed: () => Navigator.of(context).pop(),
                    child: Text(l10n.commonCancel),
                  ),
                  const SizedBox(width: 8),
                  FilledButton(
                    key: const Key('ide-map-calib-save'),
                    onPressed: _handleSave,
                    child: Text(l10n.ideMapCalibSaveAction),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildInteractivePreview(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    SvgThemePalette palette,
  ) {
    final platform = Theme.of(context).platform;
    final p1 = _mode == BasemapCalibrationMode.twoPoints
        ? _anchorAPx
        : _mode == BasemapCalibrationMode.ruler
        ? _rulerAPx
        : null;
    final p2 = _mode == BasemapCalibrationMode.twoPoints
        ? _anchorBPx
        : _mode == BasemapCalibrationMode.ruler
        ? _rulerBPx
        : null;

    return Container(
      decoration: BoxDecoration(
        color: tokens.canvas,
        borderRadius: BorderRadius.circular(YggRadii.sm),
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: LayoutBuilder(
        builder: (BuildContext ctx, BoxConstraints box) {
          final fitRect = _fitImageRect(
            Size(box.maxWidth, box.maxHeight),
            _imageWidth,
            _imageHeight,
          );
          return GestureDetector(
            key: const Key('ide-map-calib-preview'),
            behavior: HitTestBehavior.opaque,
            onTapDown: (TapDownDetails d) {
              if (_mode == BasemapCalibrationMode.manual) return;
              if (fitRect.width <= 0 || fitRect.height <= 0) return;
              final px =
                  ((d.localPosition.dx - fitRect.left) /
                          fitRect.width *
                          _imageWidth)
                      .clamp(0.0, _imageWidth);
              final py =
                  ((d.localPosition.dy - fitRect.top) /
                          fitRect.height *
                          _imageHeight)
                      .clamp(0.0, _imageHeight);
              _handlePreviewTap(Offset(px, py));
            },
            child: CustomPaint(
              painter: _CalibrationPreviewPainter(
                fitRect: fitRect,
                imageWidth: _imageWidth,
                imageHeight: _imageHeight,
                svgDocument: widget.svgDocument,
                bitmapImage: widget.bitmapImage,
                palette: palette,
                tokens: tokens,
                pointA: p1,
                pointB: p2,
                drawRulerLine: _mode == BasemapCalibrationMode.ruler,
                fontFamily:
                    DefaultTextStyle.of(context).style.fontFamily ??
                    yggUiFontFamily(platform: platform) ??
                    yggUiFontFallback(platform: platform).first,
                fontFamilyFallback: yggUiFontFallback(platform: platform),
              ),
              size: Size.infinite,
            ),
          );
        },
      ),
    );
  }

  Rect _fitImageRect(Size box, double imgW, double imgH) {
    const margin = 12.0;
    final availW = math.max(1.0, box.width - margin * 2);
    final availH = math.max(1.0, box.height - margin * 2);
    final scale = math.min(availW / imgW, availH / imgH);
    final drawW = imgW * scale;
    final drawH = imgH * scale;
    return Rect.fromLTWH(
      (box.width - drawW) / 2,
      (box.height - drawH) / 2,
      drawW,
      drawH,
    );
  }

  Widget _buildModeControls(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    switch (_mode) {
      case BasemapCalibrationMode.twoPoints:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              l10n.ideMapCalibTapImageHint,
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.inkSecondary),
            ),
            const SizedBox(height: 10),
            _buildAnchorCard(
              context,
              l10n,
              tokens,
              slot: 0,
              title: l10n.ideMapCalibAnchorOne,
              px: _anchorAPx,
              selectedNodeId: _anchorANodeId,
              xCtrl: _anchorAXCtrl,
              yCtrl: _anchorAYCtrl,
              xKey: const Key('ide-map-calib-a-x'),
              yKey: const Key('ide-map-calib-a-y'),
            ),
            const SizedBox(height: 10),
            _buildAnchorCard(
              context,
              l10n,
              tokens,
              slot: 1,
              title: l10n.ideMapCalibAnchorTwo,
              px: _anchorBPx,
              selectedNodeId: _anchorBNodeId,
              xCtrl: _anchorBXCtrl,
              yCtrl: _anchorBYCtrl,
              xKey: const Key('ide-map-calib-b-x'),
              yKey: const Key('ide-map-calib-b-y'),
            ),
            const SizedBox(height: 10),
            _buildCalibrationStatusBox(context, l10n, tokens),
          ],
        );
      case BasemapCalibrationMode.ruler:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              l10n.ideMapCalibRulerHint,
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.inkSecondary),
            ),
            const SizedBox(height: 10),
            _buildRulerPointChip(
              context,
              l10n,
              tokens,
              slot: 0,
              label: l10n.ideMapCalibPointOne,
              px: _rulerAPx,
            ),
            const SizedBox(height: 6),
            _buildRulerPointChip(
              context,
              l10n,
              tokens,
              slot: 1,
              label: l10n.ideMapCalibPointTwo,
              px: _rulerBPx,
            ),
            const SizedBox(height: 12),
            _buildSmallField(
              context,
              tokens,
              fieldKey: const Key('ide-map-calib-ruler-dist'),
              controller: _rulerDistCtrl,
              label: l10n.ideMapCalibRulerDistanceLabel,
              hint: l10n.ideMapCalibRulerDistanceHint,
              onChanged: (_) => unawaited(_recomputeCalibration()),
            ),
            const SizedBox(height: 8),
            Row(
              children: <Widget>[
                Expanded(
                  child: _buildSmallField(
                    context,
                    tokens,
                    fieldKey: const Key('ide-map-calib-center-x'),
                    controller: _rulerCenterXCtrl,
                    label: l10n.ideMapCalibCenterXLabel,
                    onChanged: (_) => unawaited(_recomputeCalibration()),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: _buildSmallField(
                    context,
                    tokens,
                    fieldKey: const Key('ide-map-calib-center-y'),
                    controller: _rulerCenterYCtrl,
                    label: l10n.ideMapCalibCenterYLabel,
                    onChanged: (_) => unawaited(_recomputeCalibration()),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            _buildCalibrationStatusBox(context, l10n, tokens),
          ],
        );
      case BasemapCalibrationMode.manual:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              l10n.ideMapCalibManualHint,
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.inkSecondary),
            ),
            const SizedBox(height: 12),
            Row(
              children: <Widget>[
                Expanded(
                  child: _buildSmallField(
                    context,
                    tokens,
                    fieldKey: const Key('ide-map-calib-west'),
                    controller: _westCtrl,
                    label: l10n.ideMapCalibWestLabel,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: _buildSmallField(
                    context,
                    tokens,
                    fieldKey: const Key('ide-map-calib-east'),
                    controller: _eastCtrl,
                    label: l10n.ideMapCalibEastLabel,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              children: <Widget>[
                Expanded(
                  child: _buildSmallField(
                    context,
                    tokens,
                    fieldKey: const Key('ide-map-calib-south'),
                    controller: _southCtrl,
                    label: l10n.ideMapCalibSouthLabel,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: _buildSmallField(
                    context,
                    tokens,
                    fieldKey: const Key('ide-map-calib-north'),
                    controller: _northCtrl,
                    label: l10n.ideMapCalibNorthLabel,
                  ),
                ),
              ],
            ),
            if (_calibError != null) ...<Widget>[
              const SizedBox(height: 10),
              Text(
                _calibError!,
                key: const Key('ide-map-calib-error'),
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.semanticError,
                ),
              ),
            ],
          ],
        );
    }
  }

  Widget _buildAnchorCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required int slot,
    required String title,
    required Offset? px,
    required String selectedNodeId,
    required TextEditingController xCtrl,
    required TextEditingController yCtrl,
    required Key xKey,
    required Key yKey,
  }) {
    final active = _activeAnchorSlot == slot;
    final posNodes = _positionedLayerNodes;

    return InkWell(
      key: Key('ide-map-calib-anchor-slot-$slot'),
      borderRadius: BorderRadius.circular(YggRadii.sm),
      onTap: () => setState(() => _activeAnchorSlot = slot),
      child: Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: active ? tokens.surfaceElevated : tokens.surfaceSubtle,
          borderRadius: BorderRadius.circular(YggRadii.sm),
          border: Border.all(
            color: active ? tokens.borderStrong : tokens.borderSubtle,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Icon(
                  YggIcons.calibrateAnchor,
                  size: 13.5,
                  color: slot == 0
                      ? tokens.accentPrimary
                      : tokens.semanticWarning,
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    title,
                    style: Theme.of(context).textTheme.labelMedium?.copyWith(
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                Text(
                  px != null
                      ? l10n.ideMapCalibPixelPos(
                          px.dx.round().toString(),
                          px.dy.round().toString(),
                        )
                      : l10n.ideMapCalibPickPointPrompt,
                  style: yggMonoTextStyle(
                    base: Theme.of(context).textTheme.labelSmall,
                    platform: Theme.of(context).platform,
                    fontSize: 10.5,
                    color: tokens.inkSecondary,
                  ),
                ),
              ],
            ),
            if (posNodes.isNotEmpty) ...<Widget>[
              const SizedBox(height: 6),
              YggCompactDropdown<String>(
                key: Key('ide-map-calib-node-picker-$slot'),
                leadingIcon: YggIcons.location,
                prefixLabel: l10n.ideMapCalibSelectLocation,
                maxWidth: 256,
                height: 26,
                value: selectedNodeId,
                onSelected: (String id) => _selectAnchorNode(slot, id),
                options: <YggDropdownOption<String>>[
                  for (final n in posNodes)
                    YggDropdownOption<String>(
                      value: n.id,
                      label: n.name,
                      itemKey: Key('ide-map-calib-node-opt-$slot-${n.id}'),
                    ),
                  YggDropdownOption<String>(
                    value: _customNodeId,
                    label: l10n.ideMapCalibCustomCoord,
                    itemKey: Key('ide-map-calib-node-opt-$slot-custom'),
                  ),
                ],
              ),
            ],
            const SizedBox(height: 6),
            Row(
              children: <Widget>[
                Expanded(
                  child: _buildSmallField(
                    context,
                    tokens,
                    fieldKey: xKey,
                    controller: xCtrl,
                    label: l10n.ideMapCoordAxisX,
                    onChanged: (_) {
                      if (slot == 0) {
                        _anchorANodeId = _customNodeId;
                      } else {
                        _anchorBNodeId = _customNodeId;
                      }
                      unawaited(_recomputeCalibration());
                    },
                  ),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: _buildSmallField(
                    context,
                    tokens,
                    fieldKey: yKey,
                    controller: yCtrl,
                    label: l10n.ideMapCoordAxisY,
                    onChanged: (_) {
                      if (slot == 0) {
                        _anchorANodeId = _customNodeId;
                      } else {
                        _anchorBNodeId = _customNodeId;
                      }
                      unawaited(_recomputeCalibration());
                    },
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildRulerPointChip(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required int slot,
    required String label,
    required Offset? px,
  }) {
    final active = _activeRulerSlot == slot;
    return InkWell(
      key: Key('ide-map-calib-ruler-slot-$slot'),
      borderRadius: BorderRadius.circular(YggRadii.sm),
      onTap: () => setState(() => _activeRulerSlot = slot),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
        decoration: BoxDecoration(
          color: active ? tokens.surfaceElevated : tokens.surfaceSubtle,
          borderRadius: BorderRadius.circular(YggRadii.sm),
          border: Border.all(
            color: active ? tokens.borderStrong : tokens.borderSubtle,
          ),
        ),
        child: Row(
          children: <Widget>[
            Icon(
              YggIcons.calibrateAnchor,
              size: 13.5,
              color: slot == 0 ? tokens.accentPrimary : tokens.semanticWarning,
            ),
            const SizedBox(width: 6),
            Expanded(
              child: Text(
                label,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            Text(
              px != null
                  ? l10n.ideMapCalibPixelPos(
                      px.dx.round().toString(),
                      px.dy.round().toString(),
                    )
                  : l10n.ideMapCalibPickPointPrompt,
              style: yggMonoTextStyle(
                base: Theme.of(context).textTheme.labelSmall,
                platform: Theme.of(context).platform,
                fontSize: 10.5,
                color: tokens.inkSecondary,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSmallField(
    BuildContext context,
    YggThemeTokens tokens, {
    required Key fieldKey,
    required TextEditingController controller,
    required String label,
    String? hint,
    ValueChanged<String>? onChanged,
  }) {
    return TextField(
      key: fieldKey,
      controller: controller,
      onChanged: onChanged,
      style: yggMonoTextStyle(
        base: Theme.of(context).textTheme.labelSmall,
        platform: Theme.of(context).platform,
        fontSize: 11.5,
        color: tokens.inkPrimary,
      ),
      decoration: InputDecoration(
        isDense: true,
        filled: true,
        fillColor: tokens.surface,
        labelText: label,
        hintText: hint,
        labelStyle: TextStyle(fontSize: 11, color: tokens.inkSecondary),
        contentPadding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(YggRadii.sm),
          borderSide: BorderSide(color: tokens.borderSubtle),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(YggRadii.sm),
          borderSide: BorderSide(color: tokens.borderSubtle),
        ),
      ),
    );
  }

  Widget _buildCalibrationStatusBox(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    if (_calibError != null && _calibError!.isNotEmpty) {
      return Container(
        key: const Key('ide-map-calib-error'),
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: tokens.semanticError.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(YggRadii.sm),
        ),
        child: Text(
          _calibError!,
          style: Theme.of(
            context,
          ).textTheme.labelSmall?.copyWith(color: tokens.semanticError),
        ),
      );
    }
    if (_computedBoundsLabels == null) {
      return const SizedBox.shrink();
    }
    return Container(
      key: const Key('ide-map-calib-result-box'),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: tokens.surfaceSubtle,
        borderRadius: BorderRadius.circular(YggRadii.sm),
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            l10n.ideMapCalibPreviewBounds(_computedBoundsLabels!.join(', ')),
            key: const Key('ide-map-calib-result-bounds'),
            style: yggMonoTextStyle(
              base: Theme.of(context).textTheme.labelSmall,
              platform: Theme.of(context).platform,
              fontSize: 11,
              color: tokens.inkPrimary,
            ),
          ),
          if (_fitErrorLabel != null) ...<Widget>[
            const SizedBox(height: 4),
            Text(
              l10n.ideMapCalibFitError(_fitErrorLabel!),
              key: const Key('ide-map-calib-result-error'),
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                fontSize: 11,
                color: tokens.inkSecondary,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _CalibrationPreviewPainter extends CustomPainter {
  const _CalibrationPreviewPainter({
    required this.fitRect,
    required this.imageWidth,
    required this.imageHeight,
    required this.svgDocument,
    required this.bitmapImage,
    required this.palette,
    required this.tokens,
    required this.pointA,
    required this.pointB,
    required this.drawRulerLine,
    this.fontFamily,
    this.fontFamilyFallback,
  });

  final Rect fitRect;
  final double imageWidth;
  final double imageHeight;
  final SvgDocument? svgDocument;
  final ui.Image? bitmapImage;
  final SvgThemePalette palette;
  final YggThemeTokens tokens;
  final Offset? pointA;
  final Offset? pointB;
  final bool drawRulerLine;
  final String? fontFamily;
  final List<String>? fontFamilyFallback;

  Offset _toCanvas(Offset px) {
    return Offset(
      fitRect.left + (px.dx / math.max(1e-6, imageWidth)) * fitRect.width,
      fitRect.top + (px.dy / math.max(1e-6, imageHeight)) * fitRect.height,
    );
  }

  @override
  void paint(Canvas canvas, Size size) {
    // 背景图框
    canvas.drawRect(
      fitRect,
      Paint()
        ..color = tokens.surface
        ..style = PaintingStyle.fill,
    );

    if (svgDocument != null) {
      WorldMapSvgBasemapPainter(
        document: svgDocument!,
        palette: palette,
        targetRect: fitRect,
        opacity: 1.0,
        stretchToBounds: true,
        fontFamily: fontFamily,
        fontFamilyFallback: fontFamilyFallback,
      ).paint(canvas, size);
    } else if (bitmapImage != null) {
      final src = Rect.fromLTWH(
        0,
        0,
        bitmapImage!.width.toDouble(),
        bitmapImage!.height.toDouble(),
      );
      canvas.drawImageRect(
        bitmapImage!,
        src,
        fitRect,
        Paint()..filterQuality = FilterQuality.medium,
      );
    }

    canvas.drawRect(
      fitRect,
      Paint()
        ..color = tokens.borderSubtle
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.0,
    );

    final cA = pointA != null ? _toCanvas(pointA!) : null;
    final cB = pointB != null ? _toCanvas(pointB!) : null;

    if (drawRulerLine && cA != null && cB != null) {
      canvas.drawLine(
        cA,
        cB,
        Paint()
          ..color = tokens.semanticWarning
          ..strokeWidth = 2.0
          ..strokeCap = StrokeCap.round,
      );
    }

    if (cA != null) {
      _drawCrosshair(canvas, cA, '1', tokens.accentPrimary);
    }
    if (cB != null) {
      _drawCrosshair(canvas, cB, '2', tokens.semanticWarning);
    }
  }

  void _drawCrosshair(Canvas canvas, Offset center, String tag, Color color) {
    final haloPaint = Paint()
      ..color = tokens.surface.withValues(alpha: 0.9)
      ..strokeWidth = 3.2
      ..style = PaintingStyle.stroke;
    final linePaint = Paint()
      ..color = color
      ..strokeWidth = 1.6
      ..style = PaintingStyle.stroke;

    canvas.drawLine(
      Offset(center.dx - 11, center.dy),
      Offset(center.dx + 11, center.dy),
      haloPaint,
    );
    canvas.drawLine(
      Offset(center.dx, center.dy - 11),
      Offset(center.dx, center.dy + 11),
      haloPaint,
    );
    canvas.drawLine(
      Offset(center.dx - 10, center.dy),
      Offset(center.dx + 10, center.dy),
      linePaint,
    );
    canvas.drawLine(
      Offset(center.dx, center.dy - 10),
      Offset(center.dx, center.dy + 10),
      linePaint,
    );
    canvas.drawCircle(center, 4.5, Paint()..color = tokens.surface);
    canvas.drawCircle(center, 4.5, linePaint);

    final badgeCenter = Offset(center.dx + 12, center.dy - 12);
    canvas.drawCircle(badgeCenter, 8, Paint()..color = color);
    final tp = TextPainter(
      text: TextSpan(
        text: tag,
        style: TextStyle(
          fontFamily: fontFamily,
          fontFamilyFallback: fontFamilyFallback,
          fontSize: 10,
          fontWeight: FontWeight.w700,
          color: tokens.canvas,
        ),
      ),
      textDirection: TextDirection.ltr,
    )..layout();
    tp.paint(
      canvas,
      Offset(badgeCenter.dx - tp.width / 2, badgeCenter.dy - tp.height / 2),
    );
  }

  @override
  bool shouldRepaint(covariant _CalibrationPreviewPainter oldDelegate) =>
      oldDelegate.fitRect != fitRect ||
      oldDelegate.svgDocument?.contentHash != svgDocument?.contentHash ||
      oldDelegate.bitmapImage != bitmapImage ||
      oldDelegate.palette != palette ||
      oldDelegate.tokens != tokens ||
      oldDelegate.pointA != pointA ||
      oldDelegate.pointB != pointB ||
      oldDelegate.drawRulerLine != drawRulerLine;
}
