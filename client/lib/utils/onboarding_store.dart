import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';

/// 新手引导完成状态的轻量本地存储（独立于 Rust `AppSettings`，不改动 FFI 契约）。
///
/// 读写 `$appDataDir/onboarding_state.json`，目录为空或文件 I/O 异常时静默兜底内存状态。
abstract final class OnboardingStore {
  static const String fileName = 'onboarding_state.json';

  static final Map<String, bool> _memoryFallback = <String, bool>{};

  static File _fileFor(String appDataDir) {
    final normalized = appDataDir.endsWith(Platform.pathSeparator)
        ? appDataDir.substring(0, appDataDir.length - 1)
        : appDataDir;
    return File('$normalized${Platform.pathSeparator}$fileName');
  }

  /// 判断当前数据目录是否已完成或跳过新手引导。
  static Future<bool> isCompleted(String appDataDir) async {
    final trimmed = appDataDir.trim();
    if (trimmed.isEmpty) {
      return _memoryFallback[''] ?? false;
    }
    try {
      final file = _fileFor(trimmed);
      if (!file.existsSync()) {
        return _memoryFallback[trimmed] ?? false;
      }
      final raw = file.readAsStringSync();
      final decoded = jsonDecode(raw);
      if (decoded is Map && decoded['completed'] == true) {
        return true;
      }
      return false;
    } catch (_) {
      return _memoryFallback[trimmed] ?? false;
    }
  }

  /// 持久化标记新手引导已完成（写入 `$appDataDir/onboarding_state.json`）。
  static Future<void> markCompleted(String appDataDir) async {
    final trimmed = appDataDir.trim();
    if (trimmed.isEmpty) {
      _memoryFallback[''] = true;
      return;
    }
    try {
      final dir = Directory(trimmed);
      if (!dir.existsSync()) {
        dir.createSync(recursive: true);
      }
      final file = _fileFor(trimmed);
      file.writeAsStringSync(
        jsonEncode(<String, Object?>{
          'completed': true,
          'version': 1,
          'completedAt': DateTime.now().toUtc().toIso8601String(),
        }),
      );
      _memoryFallback.remove(trimmed);
    } catch (_) {
      _memoryFallback[trimmed] = true;
    }
  }

  @visibleForTesting
  static void clearMemoryFallback() => _memoryFallback.clear();
}
