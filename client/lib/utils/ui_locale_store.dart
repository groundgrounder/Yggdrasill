import 'dart:convert';
import 'dart:io';
import 'dart:ui';

import 'package:flutter/foundation.dart';

/// Valid persisted UI language mode values: `system`, `en`, or `zh`.
const String kYggUiLocaleModeSystem = 'system';
const String kYggUiLocaleModeEn = 'en';
const String kYggUiLocaleModeZh = 'zh';

/// Normalizes a raw locale mode string into one of `'system' | 'en' | 'zh'`.
String normalizeYggUiLocaleMode(String? raw) {
  switch (raw?.trim().toLowerCase()) {
    case kYggUiLocaleModeEn:
      return kYggUiLocaleModeEn;
    case kYggUiLocaleModeZh:
      return kYggUiLocaleModeZh;
    default:
      return kYggUiLocaleModeSystem;
  }
}

/// Resolves the effective Flutter [Locale] for the given UI language [mode].
///
/// - `'en'` always resolves to `Locale('en')`.
/// - `'zh'` always resolves to `Locale('zh')`.
/// - `'system'` resolves to `Locale('zh')` under headless `FLUTTER_TEST` runs
///   for deterministic test behavior, or follows [systemLocale] /
///   [PlatformDispatcher.instance.locale] in real runtime (`'zh'` for Chinese
///   locales, `'en'` for all other languages).
Locale resolveYggUiLocale({
  required String mode,
  Locale? systemLocale,
  bool? isFlutterTest,
}) {
  final normalized = normalizeYggUiLocaleMode(mode);
  if (normalized == kYggUiLocaleModeEn) {
    return const Locale('en');
  }
  if (normalized == kYggUiLocaleModeZh) {
    return const Locale('zh');
  }
  final runningInTest =
      isFlutterTest ?? (Platform.environment['FLUTTER_TEST'] == 'true');
  if (runningInTest) {
    return const Locale('zh');
  }
  final effectiveSystem = systemLocale ?? PlatformDispatcher.instance.locale;
  if (effectiveSystem.languageCode.toLowerCase() == 'zh') {
    return const Locale('zh');
  }
  return const Locale('en');
}

/// Lightweight local persistence for UI language preference (`$appDataDir/ui_locale.json`),
/// decoupled from Rust `AppSettings` and FFI contracts.
///
/// Falls back to an in-memory map when `appDataDir` is empty or file I/O fails.
abstract final class UiLocaleStore {
  static const String fileName = 'ui_locale.json';

  static final Map<String, String> _memoryFallback = <String, String>{};

  static File _fileFor(String appDataDir) {
    final normalized = appDataDir.endsWith(Platform.pathSeparator)
        ? appDataDir.substring(0, appDataDir.length - 1)
        : appDataDir;
    return File('$normalized${Platform.pathSeparator}$fileName');
  }

  /// Synchronously loads the persisted UI locale mode (`'system' | 'en' | 'zh'`).
  static String loadModeSync(String appDataDir) {
    final trimmed = appDataDir.trim();
    if (trimmed.isEmpty) {
      return _memoryFallback[''] ?? kYggUiLocaleModeSystem;
    }
    try {
      final file = _fileFor(trimmed);
      if (!file.existsSync()) {
        return _memoryFallback[trimmed] ?? kYggUiLocaleModeSystem;
      }
      final decoded = jsonDecode(file.readAsStringSync());
      if (decoded is Map) {
        return normalizeYggUiLocaleMode(decoded['mode']?.toString());
      }
      return kYggUiLocaleModeSystem;
    } catch (_) {
      return _memoryFallback[trimmed] ?? kYggUiLocaleModeSystem;
    }
  }

  /// Loads the persisted UI locale mode (`'system' | 'en' | 'zh'`).
  static Future<String> loadMode(String appDataDir) async =>
      loadModeSync(appDataDir);

  /// Persists the selected UI locale mode to `$appDataDir/ui_locale.json`.
  static Future<void> saveMode(String appDataDir, String mode) async {
    final normalized = normalizeYggUiLocaleMode(mode);
    final trimmed = appDataDir.trim();
    if (trimmed.isEmpty) {
      _memoryFallback[''] = normalized;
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
          'mode': normalized,
          'version': 1,
          'updatedAt': DateTime.now().toUtc().toIso8601String(),
        }),
      );
      _memoryFallback.remove(trimmed);
    } catch (_) {
      _memoryFallback[trimmed] = normalized;
    }
  }

  @visibleForTesting
  static void clearMemoryFallback() => _memoryFallback.clear();
}
