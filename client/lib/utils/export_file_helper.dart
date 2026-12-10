import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart';

/// 导出保存对话框回调签名，默认委托 `FilePicker.saveFile`，测试可注入替身。
typedef ExportSaveFileFn =
    Future<Uri?> Function({
      required String fileName,
      required Uint8List bytes,
      required String mimeType,
    });

/// 单次导出成功后的结果封装。
class ExportFileResult<T> {
  const ExportFileResult({
    required this.artifact,
    required this.savedUri,
    required this.destinationLabel,
  });

  final T artifact;
  final Uri savedUri;
  final String destinationLabel;
}

Future<Uri?> _defaultSaveFile({
  required String fileName,
  required Uint8List bytes,
  required String mimeType,
}) {
  return FilePicker.saveFile(
    fileName: fileName,
    bytes: bytes,
    mimeType: mimeType,
  );
}

/// 统一导出助手：
/// - 先由 `produceStageFile` 将导出产物写入临时中转文件 `stagePath`；
/// - 调起系统保存对话框，若用户取消（返回 `null`）直接返回 `null`，调用方不得弹误导性成功提示；
/// - 无论成功、取消还是异常，均在 `finally` 中尽最大努力删除中转文件，避免滞留临时导出副本。
Future<ExportFileResult<T>?> exportStagedFile<T>({
  required String stagePath,
  required String fileName,
  required String mimeType,
  required Future<T> Function(String stagePath) produceStageFile,
  @visibleForTesting ExportSaveFileFn? saveFileOverride,
}) async {
  final stageFile = File(stagePath);
  try {
    final artifact = await produceStageFile(stagePath);
    final bytes = await stageFile.readAsBytes();
    final saver = saveFileOverride ?? _defaultSaveFile;
    final savedUri = await saver(
      fileName: fileName,
      bytes: bytes,
      mimeType: mimeType,
    );
    if (savedUri == null) {
      return null;
    }
    final destLabel = savedUri.scheme == 'file'
        ? savedUri.toFilePath()
        : savedUri.toString();
    return ExportFileResult<T>(
      artifact: artifact,
      savedUri: savedUri,
      destinationLabel: destLabel,
    );
  } finally {
    try {
      if (await stageFile.exists()) {
        await stageFile.delete();
      }
    } catch (_) {
      // 忽略中转临时文件清理异常
    }
  }
}
