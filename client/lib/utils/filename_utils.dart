// 文件名清洗与 Unicode 标量安全截断工具。

final RegExp _illegalFileNameChars = RegExp(r'[\x00-\x1F\x7F/\\:*?"<>|]+');
final RegExp _whitespaceCollapse = RegExp(r'\s+');
final RegExp _edgeTrim = RegExp(r'^[\s._-]+|[\s._-]+$');
final RegExp _windowsReservedDeviceRe = RegExp(
  r'^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$',
  caseSensitive: false,
);

/// 判断文件名主体（首 `.` 之前）是否为 Windows 保留设备名。
bool isWindowsReservedDeviceName(String name) {
  final trimmed = name.trim();
  if (trimmed.isEmpty) return false;
  final dotIdx = trimmed.indexOf('.');
  final stem = (dotIdx >= 0 ? trimmed.substring(0, dotIdx) : trimmed).trim();
  return _windowsReservedDeviceRe.hasMatch(stem);
}

/// 按 Unicode 标量（runes）安全截断字符串，绝不切开 UTF-16 代理对（如 Emoji 或扩展汉字）。
String truncateByRunes(String input, int maxRunes) {
  if (maxRunes <= 0 || input.isEmpty) return '';
  final runes = input.runes;
  if (runes.length <= maxRunes) return input;
  return String.fromCharCodes(runes.take(maxRunes));
}

/// 清洗导出文件名（不含扩展名）：剔除 `/\:*?"<>|` 与控制字符、归并空白、规避 Windows 保留设备名并做安全回退与截断。
String sanitizeFileName(
  String raw, {
  String fallback = 'yggdrasill_export',
  int maxRunes = 80,
}) {
  final replaced = raw
      .replaceAll(_illegalFileNameChars, '_')
      .replaceAll(_whitespaceCollapse, ' ')
      .trim()
      .replaceAll(_edgeTrim, '');
  final candidate = replaced.isEmpty ? fallback : replaced;
  final truncated = truncateByRunes(candidate, maxRunes).replaceAll(_edgeTrim, '');
  final resolved = truncated.isEmpty ? fallback : truncated;
  if (isWindowsReservedDeviceName(resolved)) {
    return '_$resolved';
  }
  return resolved;
}

/// 生成带安全扩展名的导出文件名。
String sanitizeExportFileName(
  String rawTitle,
  String extension, {
  String fallback = 'yggdrasill_export',
}) {
  final cleanExt = extension
      .replaceAll(RegExp(r'[^a-zA-Z0-9]+'), '')
      .toLowerCase();
  final base = sanitizeFileName(rawTitle, fallback: fallback);
  return cleanExt.isEmpty ? base : '$base.$cleanExt';
}
