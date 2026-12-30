import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../bridge/ygg_bridge.dart';

const String kCliBackendApi = 'api';
const String kCliBackendCli = 'cli';
const String kCliCustomPresetId = 'custom';
const String kCliAdapterAcp = 'acp';
const String kCliAdapterCodex = 'codex';
const String kCliProxyFollow = 'follow';
const String kCliProxyCustom = 'custom';
const String kCliProxyDirect = 'direct';
const String kCliPermInteractive = 'interactive';
const String kCliPermAutoApprove = 'auto_approve';
const String kCliPermReadOnly = 'read_only';
const String kCliEndpointPrefix = 'ygg-cli://';
const String kCliHeaderAppDataDir = 'x-ygg-app-data-dir';
const String kCliHeaderProfileJson = 'x-ygg-cli-profile-json';

enum CliRoleSlot { primary, bookkeeper }

/// 13 项内置 CLI Agent 预设单源清单（与 Rust `CLI_AGENT_PRESETS` 逐项对齐）。
class CliPresetSpec {
  const CliPresetSpec({
    required this.id,
    required this.displayName,
    required this.binaryName,
    required this.adapter,
    required this.suggestedArgs,
  });

  final String id;
  final String displayName;
  final String binaryName;
  final String adapter;
  final List<String> suggestedArgs;
}

const List<CliPresetSpec> kBuiltinCliPresets = <CliPresetSpec>[
  CliPresetSpec(
    id: 'agy',
    displayName: 'Antigravity CLI',
    binaryName: 'agy',
    adapter: kCliAdapterAcp,
    suggestedArgs: <String>['acp', '--stdio'],
  ),
  CliPresetSpec(
    id: 'omp',
    displayName: 'OMP',
    binaryName: 'omp',
    adapter: kCliAdapterAcp,
    suggestedArgs: <String>['--mode=acp'],
  ),
  CliPresetSpec(
    id: 'codex',
    displayName: 'Codex',
    binaryName: 'codex',
    adapter: kCliAdapterCodex,
    suggestedArgs: <String>['app-server', '--stdio'],
  ),
  CliPresetSpec(
    id: 'claude-code',
    displayName: 'Claude Code',
    binaryName: 'claude-agent-acp',
    adapter: kCliAdapterAcp,
    suggestedArgs: <String>[],
  ),
  CliPresetSpec(
    id: 'opencode',
    displayName: 'OpenCode',
    binaryName: 'opencode',
    adapter: kCliAdapterAcp,
    suggestedArgs: <String>['acp'],
  ),
  CliPresetSpec(
    id: 'hermes',
    displayName: 'Hermes',
    binaryName: 'hermes',
    adapter: kCliAdapterAcp,
    suggestedArgs: <String>['acp'],
  ),
  CliPresetSpec(
    id: 'pi',
    displayName: 'Pi',
    binaryName: 'pi-acp',
    adapter: kCliAdapterAcp,
    suggestedArgs: <String>[],
  ),
  CliPresetSpec(
    id: 'gemini',
    displayName: 'Gemini CLI',
    binaryName: 'gemini',
    adapter: kCliAdapterAcp,
    suggestedArgs: <String>['--acp'],
  ),
  CliPresetSpec(
    id: 'copilot',
    displayName: 'GitHub Copilot',
    binaryName: 'copilot',
    adapter: kCliAdapterAcp,
    suggestedArgs: <String>['--acp'],
  ),
  CliPresetSpec(
    id: 'kimi',
    displayName: 'Kimi CLI',
    binaryName: 'kimi',
    adapter: kCliAdapterAcp,
    suggestedArgs: <String>['acp'],
  ),
  CliPresetSpec(
    id: 'qwen',
    displayName: 'Qwen Code',
    binaryName: 'qwen',
    adapter: kCliAdapterAcp,
    suggestedArgs: <String>['--acp'],
  ),
  CliPresetSpec(
    id: 'goose',
    displayName: 'Goose',
    binaryName: 'goose',
    adapter: kCliAdapterAcp,
    suggestedArgs: <String>['acp'],
  ),
  CliPresetSpec(
    id: 'kiro',
    displayName: 'Kiro CLI',
    binaryName: 'kiro-cli',
    adapter: kCliAdapterAcp,
    suggestedArgs: <String>['acp'],
  ),
];

CliPresetSpec? findCliPresetSpec(String presetId) {
  final trimmed = presetId.trim();
  for (final preset in kBuiltinCliPresets) {
    if (preset.id == trimmed) return preset;
  }
  return null;
}

String cliPresetDisplayName(String? presetId, {String fallback = 'CLI'}) {
  if (presetId == null) return fallback;
  final trimmed = presetId.trim();
  if (trimmed.isEmpty) return fallback;
  final spec = findCliPresetSpec(trimmed);
  if (spec != null) return spec.displayName;
  if (trimmed == kCliCustomPresetId) return 'Custom';
  return trimmed;
}

/// 判定当前运行环境是否支持本机 CLI Agent（仅 macOS / Linux / Windows 桌面端支持）。
/// Web 恒为 `false`；测试可通过 [override] 或传入当前 [targetPlatform] 精确覆盖双分支。
bool isCliAgentDesktopSupported({
  bool? override,
  TargetPlatform? targetPlatform,
}) {
  if (override != null) return override;
  if (kIsWeb) return false;
  if (targetPlatform != null) {
    return targetPlatform == TargetPlatform.macOS ||
        targetPlatform == TargetPlatform.linux ||
        targetPlatform == TargetPlatform.windows;
  }
  return Platform.isMacOS || Platform.isLinux || Platform.isWindows;
}

/// 按上下文判定当前界面是否启用桌面本机 CLI 能力。
bool isCliAgentDesktopContext(BuildContext context, {bool? override}) {
  return isCliAgentDesktopSupported(
    override: override,
    targetPlatform: Theme.of(context).platform,
  );
}

List<String> _stringList(dynamic raw) {
  if (raw is! List) return const <String>[];
  final out = <String>[];
  final seen = <String>{};
  for (final item in raw) {
    final text = item?.toString().trim() ?? '';
    if (text.isNotEmpty && seen.add(text)) {
      out.add(text);
    }
  }
  return List<String>.unmodifiable(out);
}

List<String> _mergeUniqueStrings(Iterable<String> primary, Iterable<String> extra) {
  final out = <String>[];
  final seen = <String>{};
  for (final item in primary) {
    final text = item.trim();
    if (text.isNotEmpty && seen.add(text)) {
      out.add(text);
    }
  }
  for (final item in extra) {
    final text = item.trim();
    if (text.isNotEmpty && seen.add(text)) {
      out.add(text);
    }
  }
  return List<String>.unmodifiable(out);
}

String _normalizeBackend(dynamic raw) {
  final value = raw?.toString().trim().toLowerCase() ?? kCliBackendApi;
  return value == kCliBackendCli ? kCliBackendCli : kCliBackendApi;
}

String _normalizeAdapter(dynamic raw) {
  final value = raw?.toString().trim().toLowerCase() ?? kCliAdapterAcp;
  return value == kCliAdapterCodex ? kCliAdapterCodex : kCliAdapterAcp;
}

String _normalizeProxyMode(dynamic raw) {
  final value = raw?.toString().trim().toLowerCase() ?? kCliProxyFollow;
  if (value == kCliProxyCustom || value == kCliProxyDirect) return value;
  return kCliProxyFollow;
}

String _normalizePermissionMode(dynamic raw) {
  final value = raw?.toString().trim().toLowerCase() ?? kCliPermAutoApprove;
  if (value == kCliPermInteractive || value == kCliPermReadOnly) return value;
  return kCliPermAutoApprove;
}

String? _optTrimmedString(dynamic raw) {
  if (raw == null) return null;
  final text = raw.toString().trim();
  return text.isEmpty ? null : text;
}

/// 将用户输入的命令参数字符串按空白与基础引号拆分为参数数组。
List<String> parseCliArgsInput(String raw) {
  final input = raw.trim();
  if (input.isEmpty) return const <String>[];
  final args = <String>[];
  final buf = StringBuffer();
  String? quote;
  var escaping = false;
  var hasToken = false;
  for (var i = 0; i < input.length; i++) {
    final ch = input[i];
    if (escaping) {
      buf.write(ch);
      hasToken = true;
      escaping = false;
      continue;
    }
    if (ch == r'\' && quote != "'") {
      escaping = true;
      hasToken = true;
      continue;
    }
    if (quote != null) {
      if (ch == quote) {
        quote = null;
      } else {
        buf.write(ch);
        hasToken = true;
      }
      continue;
    }
    if (ch == '"' || ch == "'") {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (ch.trim().isEmpty) {
      if (hasToken) {
        args.add(buf.toString());
        buf.clear();
        hasToken = false;
      }
      continue;
    }
    buf.write(ch);
    hasToken = true;
  }
  if (hasToken) {
    args.add(buf.toString());
  }
  return List<String>.unmodifiable(args);
}

String formatCliArgsInput(List<String> args) {
  if (args.isEmpty) return '';
  return args
      .map((String arg) {
        if (arg.isEmpty) return '""';
        if (arg.contains(RegExp(r'\s')) || arg.contains('"')) {
          return '"${arg.replaceAll(r'\', r'\\').replaceAll('"', r'\"')}"';
        }
        return arg;
      })
      .join(' ');
}

@immutable
class CliAgentProfileModel {
  const CliAgentProfileModel({
    required this.presetId,
    required this.adapter,
    this.command = '',
    this.args = const <String>[],
    this.model = '',
    this.thoughtLevel = '',
    this.proxyMode = kCliProxyFollow,
    this.proxyUrl = '',
    this.cachedModels = const <String>[],
    this.cachedThoughtLevels = const <String>[],
  });

  factory CliAgentProfileModel.defaultPrimary() => const CliAgentProfileModel(
    presetId: 'agy',
    adapter: kCliAdapterAcp,
  );

  factory CliAgentProfileModel.defaultBookkeeper() =>
      const CliAgentProfileModel(
        presetId: 'omp',
        adapter: kCliAdapterAcp,
      );

  factory CliAgentProfileModel.fromJson(
    Map<String, dynamic> json, {
    required CliAgentProfileModel fallback,
  }) {
    final presetRaw = json['preset_id']?.toString().trim() ?? '';
    final presetId = presetRaw.isEmpty ? fallback.presetId : presetRaw;
    final presetSpec = findCliPresetSpec(presetId);
    final adapter = json['adapter'] != null
        ? _normalizeAdapter(json['adapter'])
        : (presetSpec?.adapter ?? fallback.adapter);
    final rawArgs = json['args'];
    final args = rawArgs is List
        ? List<String>.unmodifiable(
            rawArgs.map((dynamic e) => e.toString()).where((String s) => s.isNotEmpty),
          )
        : fallback.args;
    return CliAgentProfileModel(
      presetId: presetId,
      adapter: adapter,
      command: json['command']?.toString() ?? fallback.command,
      args: args,
      model: json['model']?.toString() ?? fallback.model,
      thoughtLevel: json['thought_level']?.toString() ?? fallback.thoughtLevel,
      proxyMode: json['proxy_mode'] != null
          ? _normalizeProxyMode(json['proxy_mode'])
          : fallback.proxyMode,
      proxyUrl: json['proxy_url']?.toString() ?? fallback.proxyUrl,
      cachedModels: json['cached_models'] != null
          ? _stringList(json['cached_models'])
          : fallback.cachedModels,
      cachedThoughtLevels: json['cached_thought_levels'] != null
          ? _stringList(json['cached_thought_levels'])
          : fallback.cachedThoughtLevels,
    );
  }

  final String presetId;
  final String adapter;
  final String command;
  final List<String> args;
  final String model;
  final String thoughtLevel;
  final String proxyMode;
  final String proxyUrl;
  final List<String> cachedModels;
  final List<String> cachedThoughtLevels;

  bool get isCustom => presetId.trim() == kCliCustomPresetId;

  bool get isConfigured =>
      (presetId.trim().isNotEmpty && !isCustom) || command.trim().isNotEmpty;

  CliAgentProfileModel copyWith({
    String? presetId,
    String? adapter,
    String? command,
    List<String>? args,
    String? model,
    String? thoughtLevel,
    String? proxyMode,
    String? proxyUrl,
    List<String>? cachedModels,
    List<String>? cachedThoughtLevels,
  }) {
    return CliAgentProfileModel(
      presetId: presetId ?? this.presetId,
      adapter: adapter ?? this.adapter,
      command: command ?? this.command,
      args: args != null ? List<String>.unmodifiable(args) : this.args,
      model: model ?? this.model,
      thoughtLevel: thoughtLevel ?? this.thoughtLevel,
      proxyMode: proxyMode ?? this.proxyMode,
      proxyUrl: proxyUrl ?? this.proxyUrl,
      cachedModels: cachedModels != null
          ? List<String>.unmodifiable(cachedModels)
          : this.cachedModels,
      cachedThoughtLevels: cachedThoughtLevels != null
          ? List<String>.unmodifiable(cachedThoughtLevels)
          : this.cachedThoughtLevels,
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'preset_id': presetId.trim(),
    'adapter': _normalizeAdapter(adapter),
    'command': command.trim(),
    'args': List<String>.from(args),
    'model': model.trim(),
    'thought_level': thoughtLevel.trim(),
    'proxy_mode': _normalizeProxyMode(proxyMode),
    'proxy_url': proxyUrl.trim(),
    'cached_models': List<String>.from(cachedModels),
    'cached_thought_levels': List<String>.from(cachedThoughtLevels),
  };

  String toJsonString() => jsonEncode(toJson());

  @override
  bool operator ==(Object other) {
    return other is CliAgentProfileModel &&
        other.presetId == presetId &&
        other.adapter == adapter &&
        other.command == command &&
        listEquals(other.args, args) &&
        other.model == model &&
        other.thoughtLevel == thoughtLevel &&
        other.proxyMode == proxyMode &&
        other.proxyUrl == proxyUrl &&
        listEquals(other.cachedModels, cachedModels) &&
        listEquals(other.cachedThoughtLevels, cachedThoughtLevels);
  }

  @override
  int get hashCode => Object.hash(
    presetId,
    adapter,
    command,
    Object.hashAll(args),
    model,
    thoughtLevel,
    proxyMode,
    proxyUrl,
    Object.hashAll(cachedModels),
    Object.hashAll(cachedThoughtLevels),
  );
}

@immutable
class CliAgentsConfigModel {
  const CliAgentsConfigModel({
    this.primaryBackend = kCliBackendApi,
    this.bookkeeperBackend = kCliBackendApi,
    this.permissionMode = kCliPermAutoApprove,
    required this.primaryCli,
    required this.bookkeeperCli,
  });

  factory CliAgentsConfigModel.defaults() => CliAgentsConfigModel(
    primaryBackend: kCliBackendApi,
    bookkeeperBackend: kCliBackendApi,
    permissionMode: kCliPermAutoApprove,
    primaryCli: CliAgentProfileModel.defaultPrimary(),
    bookkeeperCli: CliAgentProfileModel.defaultBookkeeper(),
  );

  factory CliAgentsConfigModel.fromJson(Map<String, dynamic> json) {
    final defaults = CliAgentsConfigModel.defaults();
    final primaryRaw = json['primary_cli'];
    final keeperRaw = json['bookkeeper_cli'];
    return CliAgentsConfigModel(
      primaryBackend: _normalizeBackend(json['primary_backend']),
      bookkeeperBackend: _normalizeBackend(json['bookkeeper_backend']),
      permissionMode: _normalizePermissionMode(json['permission_mode']),
      primaryCli: primaryRaw is Map
          ? CliAgentProfileModel.fromJson(
              Map<String, dynamic>.from(primaryRaw),
              fallback: defaults.primaryCli,
            )
          : defaults.primaryCli,
      bookkeeperCli: keeperRaw is Map
          ? CliAgentProfileModel.fromJson(
              Map<String, dynamic>.from(keeperRaw),
              fallback: defaults.bookkeeperCli,
            )
          : defaults.bookkeeperCli,
    );
  }

  factory CliAgentsConfigModel.fromJsonString(String rawJson) {
    final trimmed = rawJson.trim();
    if (trimmed.isEmpty) return CliAgentsConfigModel.defaults();
    final decoded = jsonDecode(trimmed);
    if (decoded is Map) {
      return CliAgentsConfigModel.fromJson(Map<String, dynamic>.from(decoded));
    }
    return CliAgentsConfigModel.defaults();
  }

  final String primaryBackend;
  final String bookkeeperBackend;
  final String permissionMode;
  final CliAgentProfileModel primaryCli;
  final CliAgentProfileModel bookkeeperCli;

  bool get isPrimaryCli => primaryBackend == kCliBackendCli;
  bool get isBookkeeperCli => bookkeeperBackend == kCliBackendCli;

  CliAgentsConfigModel copyWith({
    String? primaryBackend,
    String? bookkeeperBackend,
    String? permissionMode,
    CliAgentProfileModel? primaryCli,
    CliAgentProfileModel? bookkeeperCli,
  }) {
    return CliAgentsConfigModel(
      primaryBackend: primaryBackend != null
          ? _normalizeBackend(primaryBackend)
          : this.primaryBackend,
      bookkeeperBackend: bookkeeperBackend != null
          ? _normalizeBackend(bookkeeperBackend)
          : this.bookkeeperBackend,
      permissionMode: permissionMode != null
          ? _normalizePermissionMode(permissionMode)
          : this.permissionMode,
      primaryCli: primaryCli ?? this.primaryCli,
      bookkeeperCli: bookkeeperCli ?? this.bookkeeperCli,
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'primary_backend': _normalizeBackend(primaryBackend),
    'bookkeeper_backend': _normalizeBackend(bookkeeperBackend),
    'permission_mode': _normalizePermissionMode(permissionMode),
    'primary_cli': primaryCli.toJson(),
    'bookkeeper_cli': bookkeeperCli.toJson(),
  };

  String toJsonString() => jsonEncode(toJson());

  @override
  bool operator ==(Object other) {
    return other is CliAgentsConfigModel &&
        other.primaryBackend == primaryBackend &&
        other.bookkeeperBackend == bookkeeperBackend &&
        other.permissionMode == permissionMode &&
        other.primaryCli == primaryCli &&
        other.bookkeeperCli == bookkeeperCli;
  }

  @override
  int get hashCode => Object.hash(
    primaryBackend,
    bookkeeperBackend,
    permissionMode,
    primaryCli,
    bookkeeperCli,
  );
}

@immutable
class DiscoveredCliPresetModel {
  const DiscoveredCliPresetModel({
    required this.id,
    required this.displayName,
    required this.binaryName,
    required this.executable,
    required this.adapter,
    this.suggestedArgs = const <String>[],
  });

  factory DiscoveredCliPresetModel.fromJson(Map<String, dynamic> json) {
    return DiscoveredCliPresetModel(
      id: json['id']?.toString().trim() ?? '',
      displayName: json['display_name']?.toString().trim() ?? '',
      binaryName: json['binary_name']?.toString().trim() ?? '',
      executable: json['executable']?.toString().trim() ?? '',
      adapter: _normalizeAdapter(json['adapter']),
      suggestedArgs: _stringList(json['suggested_args']),
    );
  }

  static List<DiscoveredCliPresetModel> parseList(String rawJson) {
    final trimmed = rawJson.trim();
    if (trimmed.isEmpty) return const <DiscoveredCliPresetModel>[];
    final decoded = jsonDecode(trimmed);
    if (decoded is! List) return const <DiscoveredCliPresetModel>[];
    return decoded
        .whereType<Map<dynamic, dynamic>>()
        .map(
          (Map<dynamic, dynamic> m) =>
              DiscoveredCliPresetModel.fromJson(Map<String, dynamic>.from(m)),
        )
        .where((DiscoveredCliPresetModel p) => p.id.isNotEmpty)
        .toList(growable: false);
  }

  final String id;
  final String displayName;
  final String binaryName;
  final String executable;
  final String adapter;
  final List<String> suggestedArgs;
}

@immutable
class CliThoughtLevelOptionModel {
  const CliThoughtLevelOptionModel({
    required this.id,
    required this.name,
    this.description,
  });

  factory CliThoughtLevelOptionModel.fromJson(Map<String, dynamic> json) {
    final id = json['id']?.toString().trim() ?? '';
    final name = json['name']?.toString().trim() ?? '';
    return CliThoughtLevelOptionModel(
      id: id,
      name: name.isEmpty ? id : name,
      description: _optTrimmedString(json['description']),
    );
  }

  final String id;
  final String name;
  final String? description;
}

@immutable
class CliModelOptionModel {
  const CliModelOptionModel({
    required this.id,
    required this.name,
    this.description,
    this.thoughtLevels = const <CliThoughtLevelOptionModel>[],
    this.defaultThoughtLevelId,
  });

  factory CliModelOptionModel.fromJson(Map<String, dynamic> json) {
    final id = json['id']?.toString().trim() ?? '';
    final name = json['name']?.toString().trim() ?? '';
    final rawLevels = json['thought_levels'];
    final levels = rawLevels is List
        ? rawLevels
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (Map<dynamic, dynamic> m) => CliThoughtLevelOptionModel.fromJson(
                  Map<String, dynamic>.from(m),
                ),
              )
              .where((CliThoughtLevelOptionModel l) => l.id.isNotEmpty)
              .toList(growable: false)
        : const <CliThoughtLevelOptionModel>[];
    return CliModelOptionModel(
      id: id,
      name: name.isEmpty ? id : name,
      description: _optTrimmedString(json['description']),
      thoughtLevels: levels,
      defaultThoughtLevelId: _optTrimmedString(json['default_thought_level_id']),
    );
  }

  final String id;
  final String name;
  final String? description;
  final List<CliThoughtLevelOptionModel> thoughtLevels;
  final String? defaultThoughtLevelId;
}

@immutable
class CliConnectionTestModel {
  const CliConnectionTestModel({
    required this.ok,
    required this.elapsedMs,
    required this.adapter,
    this.serverName,
    this.serverVersion,
    this.models = const <CliModelOptionModel>[],
    this.currentModelId,
    this.thoughtLevels = const <CliThoughtLevelOptionModel>[],
    this.currentThoughtLevelId,
    this.error,
  });

  factory CliConnectionTestModel.fromJsonString(String rawJson) {
    final decoded = jsonDecode(rawJson);
    if (decoded is! Map) {
      return const CliConnectionTestModel(
        ok: false,
        elapsedMs: 0,
        adapter: kCliAdapterAcp,
        error: 'Invalid response',
      );
    }
    return CliConnectionTestModel.fromJson(Map<String, dynamic>.from(decoded));
  }

  factory CliConnectionTestModel.fromJson(Map<String, dynamic> json) {
    final rawModels = json['models'];
    final models = rawModels is List
        ? rawModels
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (Map<dynamic, dynamic> m) =>
                    CliModelOptionModel.fromJson(Map<String, dynamic>.from(m)),
              )
              .where((CliModelOptionModel m) => m.id.isNotEmpty)
              .toList(growable: false)
        : const <CliModelOptionModel>[];
    final rawLevels = json['thought_levels'];
    final levels = rawLevels is List
        ? rawLevels
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (Map<dynamic, dynamic> m) => CliThoughtLevelOptionModel.fromJson(
                  Map<String, dynamic>.from(m),
                ),
              )
              .where((CliThoughtLevelOptionModel l) => l.id.isNotEmpty)
              .toList(growable: false)
        : const <CliThoughtLevelOptionModel>[];
    return CliConnectionTestModel(
      ok: json['ok'] == true,
      elapsedMs: (json['elapsed_ms'] as num?)?.toInt() ?? 0,
      adapter: _normalizeAdapter(json['adapter']),
      serverName: _optTrimmedString(json['server_name']),
      serverVersion: _optTrimmedString(json['server_version']),
      models: models,
      currentModelId: _optTrimmedString(json['current_model_id']),
      thoughtLevels: levels,
      currentThoughtLevelId: _optTrimmedString(json['current_thought_level_id']),
      error: _optTrimmedString(json['error']),
    );
  }

  final bool ok;
  final int elapsedMs;
  final String adapter;
  final String? serverName;
  final String? serverVersion;
  final List<CliModelOptionModel> models;
  final String? currentModelId;
  final List<CliThoughtLevelOptionModel> thoughtLevels;
  final String? currentThoughtLevelId;
  final String? error;

  List<String> get modelIds => _stringList(models.map((m) => m.id).toList());

  List<String> get thoughtLevelIds {
    final ids = <String>[
      for (final level in thoughtLevels) level.id,
      for (final model in models)
        for (final level in model.thoughtLevels) level.id,
    ];
    return _stringList(ids);
  }
}

@immutable
class CliControlsUpdateModel {
  const CliControlsUpdateModel({
    this.sessionId,
    this.engineSessionId,
    this.cliPresetId,
    this.cliAdapter,
    this.permissionMode,
    this.models = const <CliModelOptionModel>[],
    this.thoughtLevels = const <CliThoughtLevelOptionModel>[],
    this.currentModelId,
    this.currentThoughtLevelId,
  });

  factory CliControlsUpdateModel.fromJsonString(String rawJson) {
    final decoded = jsonDecode(rawJson);
    if (decoded is! Map) return const CliControlsUpdateModel();
    final map = Map<String, dynamic>.from(decoded);
    final controls = map['controls'] is Map
        ? Map<String, dynamic>.from(map['controls'] as Map)
        : map;
    final rawModels = controls['models'];
    final models = rawModels is List
        ? rawModels
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (Map<dynamic, dynamic> m) =>
                    CliModelOptionModel.fromJson(Map<String, dynamic>.from(m)),
              )
              .where((CliModelOptionModel m) => m.id.isNotEmpty)
              .toList(growable: false)
        : const <CliModelOptionModel>[];
    final rawLevels = controls['thought_levels'];
    final levels = rawLevels is List
        ? rawLevels
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (Map<dynamic, dynamic> m) => CliThoughtLevelOptionModel.fromJson(
                  Map<String, dynamic>.from(m),
                ),
              )
              .where((CliThoughtLevelOptionModel l) => l.id.isNotEmpty)
              .toList(growable: false)
        : const <CliThoughtLevelOptionModel>[];
    return CliControlsUpdateModel(
      sessionId: _optTrimmedString(map['session_id']),
      engineSessionId: _optTrimmedString(map['engine_session_id']),
      cliPresetId: _optTrimmedString(map['cli_preset_id']),
      cliAdapter: _optTrimmedString(map['cli_adapter']),
      permissionMode: _optTrimmedString(map['permission_mode']),
      models: models,
      thoughtLevels: levels,
      currentModelId: _optTrimmedString(controls['current_model_id']),
      currentThoughtLevelId: _optTrimmedString(
        controls['current_thought_level_id'],
      ),
    );
  }

  final String? sessionId;
  final String? engineSessionId;
  final String? cliPresetId;
  final String? cliAdapter;
  final String? permissionMode;
  final List<CliModelOptionModel> models;
  final List<CliThoughtLevelOptionModel> thoughtLevels;
  final String? currentModelId;
  final String? currentThoughtLevelId;

  List<String> get modelIds => _stringList(models.map((m) => m.id).toList());

  List<String> get thoughtLevelIds {
    final ids = <String>[
      for (final level in thoughtLevels) level.id,
      for (final model in models)
        for (final level in model.thoughtLevels) level.id,
    ];
    return _stringList(ids);
  }
}

@immutable
class McpClientConfigModel {
  const McpClientConfigModel({
    required this.ok,
    required this.source,
    required this.command,
    required this.args,
    required this.configJson,
  });

  factory McpClientConfigModel.fromJsonString(String rawJson) {
    final decoded = jsonDecode(rawJson);
    if (decoded is! Map) {
      return const McpClientConfigModel(
        ok: false,
        source: 'ygg_cli',
        command: 'ygg',
        args: <String>['mcp'],
        configJson: '{}',
      );
    }
    final map = Map<String, dynamic>.from(decoded);
    final rawConfig = map['config_json']?.toString() ?? '';
    final fallbackPretty = map['mcpServers'] is Map
        ? const JsonEncoder.withIndent('  ').convert(
            <String, dynamic>{'mcpServers': map['mcpServers']},
          )
        : '{}';
    return McpClientConfigModel(
      ok: map['ok'] != false,
      source: map['source']?.toString().trim() ?? 'ygg_cli',
      command: map['command']?.toString().trim() ?? 'ygg',
      args: _stringList(map['args']),
      configJson: rawConfig.trim().isNotEmpty ? rawConfig : fallbackPretty,
    );
  }

  final bool ok;
  final String source;
  final String command;
  final List<String> args;
  final String configJson;
}

@immutable
class AgentApprovalOptionModel {
  const AgentApprovalOptionModel({
    required this.optionId,
    required this.kind,
    required this.label,
  });

  factory AgentApprovalOptionModel.fromJson(Map<String, dynamic> json) {
    final kind = json['kind']?.toString().trim() ?? 'allow_once';
    final optionId = json['option_id']?.toString().trim() ?? kind;
    final label = json['label']?.toString().trim() ?? optionId;
    return AgentApprovalOptionModel(
      optionId: optionId,
      kind: kind,
      label: label,
    );
  }

  static List<AgentApprovalOptionModel> parseList(String rawJson) {
    final trimmed = rawJson.trim();
    if (trimmed.isEmpty) return const <AgentApprovalOptionModel>[];
    final decoded = jsonDecode(trimmed);
    if (decoded is! List) return const <AgentApprovalOptionModel>[];
    return decoded
        .whereType<Map<dynamic, dynamic>>()
        .map(
          (Map<dynamic, dynamic> m) =>
              AgentApprovalOptionModel.fromJson(Map<String, dynamic>.from(m)),
        )
        .toList(growable: false);
  }

  final String optionId;
  final String kind;
  final String label;

  bool get isReject => kind == 'reject_once' || kind == 'reject_always';
  bool get isAllowAlways => kind == 'allow_always';
}

const String kUserInputDeclineResponseJson = '{"action":"decline"}';

enum AgentUserInputFieldKind {
  singleSelect,
  multiSelect,
  boolean,
  text,
  integer,
  number;

  static AgentUserInputFieldKind fromWire(String? raw) {
    return switch (raw?.trim().toLowerCase()) {
      'single_select' => AgentUserInputFieldKind.singleSelect,
      'multi_select' => AgentUserInputFieldKind.multiSelect,
      'boolean' => AgentUserInputFieldKind.boolean,
      'integer' => AgentUserInputFieldKind.integer,
      'number' => AgentUserInputFieldKind.number,
      _ => AgentUserInputFieldKind.text,
    };
  }
}

enum AgentUserInputValidationError {
  required,
  invalidOption,
  otherEmpty,
  tooFew,
  tooMany,
  invalidInteger,
  invalidNumber,
}

@immutable
class AgentUserInputOptionModel {
  const AgentUserInputOptionModel({
    required this.value,
    required this.label,
    this.description,
  });

  factory AgentUserInputOptionModel.fromJson(Map<String, dynamic> json) {
    final value = json['value']?.toString() ?? '';
    final label = json['label']?.toString() ?? '';
    return AgentUserInputOptionModel(
      value: value,
      label: label.trim().isNotEmpty ? label : value,
      description: _optTrimmedString(json['description']),
    );
  }

  final String value;
  final String label;
  final String? description;
}

@immutable
class AgentUserInputFieldModel {
  const AgentUserInputFieldModel({
    required this.id,
    this.header,
    required this.label,
    this.description,
    required this.kind,
    this.required = true,
    this.allowOther = false,
    this.isSecret = false,
    this.options = const <AgentUserInputOptionModel>[],
    this.defaultValues = const <String>[],
    this.defaultBool,
    this.minItems,
    this.maxItems,
  });

  factory AgentUserInputFieldModel.fromJson(Map<String, dynamic> json) {
    final rawOptions = json['options'];
    final options = rawOptions is List
        ? rawOptions
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (Map<dynamic, dynamic> m) => AgentUserInputOptionModel.fromJson(
                  Map<String, dynamic>.from(m),
                ),
              )
              .toList(growable: false)
        : const <AgentUserInputOptionModel>[];
    final rawDefaults = json['default_values'];
    final defaultValues = rawDefaults is List
        ? List<String>.unmodifiable(rawDefaults.map((dynamic e) => e.toString()))
        : const <String>[];
    final id = json['id']?.toString() ?? '';
    final rawLabel = json['label']?.toString() ?? '';
    return AgentUserInputFieldModel(
      id: id,
      header: _optTrimmedString(json['header']),
      label: rawLabel.trim().isNotEmpty ? rawLabel : id,
      description: _optTrimmedString(json['description']),
      kind: AgentUserInputFieldKind.fromWire(json['kind']?.toString()),
      required: json['required'] != false,
      allowOther: json['allow_other'] == true,
      isSecret: json['is_secret'] == true,
      options: options,
      defaultValues: defaultValues,
      defaultBool: json['default_bool'] is bool
          ? json['default_bool'] as bool
          : null,
      minItems: (json['min_items'] as num?)?.toInt(),
      maxItems: (json['max_items'] as num?)?.toInt(),
    );
  }

  static List<AgentUserInputFieldModel> parseList(String rawJson) {
    final trimmed = rawJson.trim();
    if (trimmed.isEmpty) return const <AgentUserInputFieldModel>[];
    final decoded = jsonDecode(trimmed);
    if (decoded is! List) return const <AgentUserInputFieldModel>[];
    return decoded
        .whereType<Map<dynamic, dynamic>>()
        .map(
          (Map<dynamic, dynamic> m) =>
              AgentUserInputFieldModel.fromJson(Map<String, dynamic>.from(m)),
        )
        .where((AgentUserInputFieldModel f) => f.id.isNotEmpty)
        .toList(growable: false);
  }

  final String id;
  final String? header;
  final String label;
  final String? description;
  final AgentUserInputFieldKind kind;
  final bool required;
  final bool allowOther;
  final bool isSecret;
  final List<AgentUserInputOptionModel> options;
  final List<String> defaultValues;
  final bool? defaultBool;
  final int? minItems;
  final int? maxItems;
}

@immutable
class AgentUserInputAnswerModel {
  const AgentUserInputAnswerModel({
    required this.fieldId,
    this.values = const <String>[],
    this.boolValue,
  });

  final String fieldId;
  final List<String> values;
  final bool? boolValue;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'field_id': fieldId,
    'values': List<String>.from(values),
    'bool_value': boolValue,
  };
}

AgentUserInputValidationError? validateUserInputField(
  AgentUserInputFieldModel field,
  AgentUserInputAnswerModel? answer,
) {
  final offeredValues = field.options.map((o) => o.value).toSet();
  switch (field.kind) {
    case AgentUserInputFieldKind.singleSelect:
      if (answer == null || answer.values.isEmpty) {
        return field.required ? AgentUserInputValidationError.required : null;
      }
      if (answer.values.length != 1) {
        return AgentUserInputValidationError.invalidOption;
      }
      final val = answer.values.first;
      if (offeredValues.contains(val)) return null;
      if (field.allowOther) {
        return val.trim().isNotEmpty
            ? null
            : AgentUserInputValidationError.otherEmpty;
      }
      return AgentUserInputValidationError.invalidOption;
    case AgentUserInputFieldKind.multiSelect:
      final min = field.minItems ?? 0;
      final max = field.maxItems;
      if (answer == null) {
        if (min > 0) return AgentUserInputValidationError.tooFew;
        return field.required ? AgentUserInputValidationError.required : null;
      }
      final values = answer.values;
      if (values.length < min) return AgentUserInputValidationError.tooFew;
      if (max != null && values.length > max) {
        return AgentUserInputValidationError.tooMany;
      }
      if (values.toSet().length != values.length ||
          values.any((v) => !offeredValues.contains(v))) {
        return AgentUserInputValidationError.invalidOption;
      }
      return null;
    case AgentUserInputFieldKind.boolean:
      if (answer?.boolValue == null) {
        return field.required ? AgentUserInputValidationError.required : null;
      }
      return null;
    case AgentUserInputFieldKind.text:
      final values = answer?.values ?? const <String>[];
      if (values.isEmpty) {
        return field.required ? AgentUserInputValidationError.required : null;
      }
      if (values.length != 1) {
        return AgentUserInputValidationError.invalidOption;
      }
      if (field.required && values.first.isEmpty) {
        return AgentUserInputValidationError.required;
      }
      return null;
    case AgentUserInputFieldKind.integer:
      final values = answer?.values ?? const <String>[];
      if (values.isEmpty || values.first.trim().isEmpty) {
        return field.required ? AgentUserInputValidationError.required : null;
      }
      if (values.length != 1 || int.tryParse(values.first.trim()) == null) {
        return AgentUserInputValidationError.invalidInteger;
      }
      return null;
    case AgentUserInputFieldKind.number:
      final values = answer?.values ?? const <String>[];
      if (values.isEmpty || values.first.trim().isEmpty) {
        return field.required ? AgentUserInputValidationError.required : null;
      }
      final parsed = values.length == 1
          ? double.tryParse(values.first.trim())
          : null;
      if (parsed == null || !parsed.isFinite) {
        return AgentUserInputValidationError.invalidNumber;
      }
      return null;
  }
}

bool canSubmitUserInputForm(
  List<AgentUserInputFieldModel> fields,
  Map<String, AgentUserInputAnswerModel> answers,
) {
  if (fields.isEmpty) return false;
  return fields.every(
    (field) => validateUserInputField(field, answers[field.id]) == null,
  );
}

List<AgentUserInputAnswerModel> buildUserInputAnswersPayload(
  List<AgentUserInputFieldModel> fields,
  Map<String, AgentUserInputAnswerModel> draftAnswers,
) {
  final out = <AgentUserInputAnswerModel>[];
  for (final field in fields) {
    final answer = draftAnswers[field.id];
    if (answer == null) continue;
    switch (field.kind) {
      case AgentUserInputFieldKind.boolean:
        if (answer.boolValue != null) {
          out.add(answer);
        }
        break;
      case AgentUserInputFieldKind.multiSelect:
        if (field.required ||
            (field.minItems ?? 0) > 0 ||
            answer.values.isNotEmpty) {
          out.add(answer);
        }
        break;
      case AgentUserInputFieldKind.singleSelect:
      case AgentUserInputFieldKind.text:
      case AgentUserInputFieldKind.integer:
      case AgentUserInputFieldKind.number:
        if (answer.values.isNotEmpty &&
            (field.required || answer.values.first.trim().isNotEmpty)) {
          out.add(answer);
        }
        break;
    }
  }
  return List<AgentUserInputAnswerModel>.unmodifiable(out);
}

String encodeUserInputSubmitResponse(List<AgentUserInputAnswerModel> answers) {
  return jsonEncode(<String, dynamic>{
    'action': 'submit',
    'answers': answers.map((a) => a.toJson()).toList(growable: false),
  });
}

@immutable
class AgentSessionSummaryModel {
  const AgentSessionSummaryModel({
    required this.sessionId,
    required this.title,
    this.titleCustomized = false,
    this.backend = kCliBackendApi,
    this.cliPresetId,
    this.cliAdapter,
    this.engineSessionId,
    this.model,
    this.thoughtLevel,
    this.permissionMode,
    this.createdAt = '',
    this.updatedAt = '',
    this.turnCount = 0,
    this.snapshotIds = const <String>[],
    this.isRunning = false,
  });

  factory AgentSessionSummaryModel.fromJson(Map<String, dynamic> json) {
    return AgentSessionSummaryModel(
      sessionId: json['session_id']?.toString().trim() ?? '',
      title: json['title']?.toString().trim() ?? '',
      titleCustomized: json['title_customized'] == true,
      backend: _normalizeBackend(json['backend']),
      cliPresetId: _optTrimmedString(json['cli_preset_id']),
      cliAdapter: _optTrimmedString(json['cli_adapter']),
      engineSessionId: _optTrimmedString(json['engine_session_id']),
      model: _optTrimmedString(json['model']),
      thoughtLevel: _optTrimmedString(json['thought_level']),
      permissionMode: _optTrimmedString(json['permission_mode']),
      createdAt: json['created_at']?.toString() ?? '',
      updatedAt: json['updated_at']?.toString() ?? '',
      turnCount: (json['turn_count'] as num?)?.toInt() ?? 0,
      snapshotIds: _stringList(json['snapshot_ids']),
      isRunning: json['is_running'] == true,
    );
  }

  factory AgentSessionSummaryModel.fromJsonString(String rawJson) {
    final decoded = jsonDecode(rawJson);
    if (decoded is Map) {
      return AgentSessionSummaryModel.fromJson(
        Map<String, dynamic>.from(decoded),
      );
    }
    throw const FormatException('Invalid agent session summary JSON');
  }

  static List<AgentSessionSummaryModel> parseList(String rawJson) {
    final trimmed = rawJson.trim();
    if (trimmed.isEmpty) return const <AgentSessionSummaryModel>[];
    final decoded = jsonDecode(trimmed);
    if (decoded is! List) return const <AgentSessionSummaryModel>[];
    return decoded
        .whereType<Map<dynamic, dynamic>>()
        .map(
          (Map<dynamic, dynamic> m) =>
              AgentSessionSummaryModel.fromJson(Map<String, dynamic>.from(m)),
        )
        .where((AgentSessionSummaryModel s) => s.sessionId.isNotEmpty)
        .toList(growable: false);
  }

  final String sessionId;
  final String title;
  final bool titleCustomized;
  final String backend;
  final String? cliPresetId;
  final String? cliAdapter;
  final String? engineSessionId;
  final String? model;
  final String? thoughtLevel;
  final String? permissionMode;
  final String createdAt;
  final String updatedAt;
  final int turnCount;
  final List<String> snapshotIds;
  final bool isRunning;

  bool get isCli => backend == kCliBackendCli;

  String get backendDisplayBadge =>
      isCli ? cliPresetDisplayName(cliPresetId, fallback: 'CLI') : 'API';
}

@immutable
class AgentSavedActivityModel {
  const AgentSavedActivityModel({
    required this.id,
    required this.kind,
    required this.name,
    this.referencePath,
    this.completed = true,
    this.ok = true,
    this.outputPreview = '',
  });

  factory AgentSavedActivityModel.fromJson(Map<String, dynamic> json) {
    return AgentSavedActivityModel(
      id: json['id']?.toString() ?? '',
      kind: json['kind']?.toString() ?? 'tool',
      name: json['name']?.toString() ?? '',
      referencePath: _optTrimmedString(json['reference_path']),
      completed: json['completed'] != false,
      ok: json['ok'] != false,
      outputPreview: json['output_preview']?.toString() ?? '',
    );
  }

  final String id;
  final String kind;
  final String name;
  final String? referencePath;
  final bool completed;
  final bool ok;
  final String outputPreview;
}

AgentTurnChangeSummary? _parseTurnChangeSummary(dynamic raw) {
  if (raw is! Map) return null;
  final map = Map<String, dynamic>.from(raw);
  final snapshotId = map['snapshot_id']?.toString() ?? '';
  if (snapshotId.isEmpty) return null;
  final rawFiles = map['files'];
  final files = <AgentFileChange>[];
  if (rawFiles is List) {
    for (final item in rawFiles) {
      if (item is! Map) continue;
      final fm = Map<String, dynamic>.from(item);
      final kindRaw = fm['kind']?.toString().toLowerCase() ?? 'modified';
      final kind = switch (kindRaw) {
        'created' => AgentFileChangeKind.created,
        'deleted' => AgentFileChangeKind.deleted,
        _ => AgentFileChangeKind.modified,
      };
      files.add(
        AgentFileChange(
          path: fm['path']?.toString() ?? '',
          kind: kind,
          linesAdded: (fm['lines_added'] as num?)?.toInt() ?? 0,
          linesRemoved: (fm['lines_removed'] as num?)?.toInt() ?? 0,
        ),
      );
    }
  }
  return AgentTurnChangeSummary(
    snapshotId: snapshotId,
    createdAt: map['created_at']?.toString() ?? '',
    userPromptPreview: map['user_prompt_preview']?.toString() ?? '',
    files: List<AgentFileChange>.unmodifiable(files),
    rolledBack: map['rolled_back'] == true,
  );
}

@immutable
class AgentSavedTurnModel {
  const AgentSavedTurnModel({
    required this.turnId,
    required this.userPrompt,
    this.assistantText = '',
    this.thoughtText = '',
    this.activities = const <AgentSavedActivityModel>[],
    this.changeSummary,
    this.steps,
    this.stepLimitReached = false,
    this.cancelled = false,
    this.errorMessage,
    this.createdAt = '',
  });

  factory AgentSavedTurnModel.fromJson(Map<String, dynamic> json) {
    final rawActivities = json['activities'];
    final activities = rawActivities is List
        ? rawActivities
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (Map<dynamic, dynamic> m) => AgentSavedActivityModel.fromJson(
                  Map<String, dynamic>.from(m),
                ),
              )
              .toList(growable: false)
        : const <AgentSavedActivityModel>[];
    return AgentSavedTurnModel(
      turnId: json['turn_id']?.toString() ?? '',
      userPrompt: json['user_prompt']?.toString() ?? '',
      assistantText: json['assistant_text']?.toString() ?? '',
      thoughtText: json['thought_text']?.toString() ?? '',
      activities: activities,
      changeSummary: _parseTurnChangeSummary(json['change_summary']),
      steps: (json['steps'] as num?)?.toInt(),
      stepLimitReached: json['step_limit_reached'] == true,
      cancelled: json['cancelled'] == true,
      errorMessage: _optTrimmedString(json['error_message']),
      createdAt: json['created_at']?.toString() ?? '',
    );
  }

  final String turnId;
  final String userPrompt;
  final String assistantText;
  final String thoughtText;
  final List<AgentSavedActivityModel> activities;
  final AgentTurnChangeSummary? changeSummary;
  final int? steps;
  final bool stepLimitReached;
  final bool cancelled;
  final String? errorMessage;
  final String createdAt;
}

@immutable
class AgentSessionTranscriptModel {
  const AgentSessionTranscriptModel({
    required this.session,
    this.turns = const <AgentSavedTurnModel>[],
    this.truncated = false,
  });

  factory AgentSessionTranscriptModel.fromJsonString(String rawJson) {
    final decoded = jsonDecode(rawJson);
    if (decoded is! Map) {
      throw const FormatException('Invalid agent session transcript JSON');
    }
    final map = Map<String, dynamic>.from(decoded);
    final rawSession = map['session'];
    final session = rawSession is Map
        ? AgentSessionSummaryModel.fromJson(
            Map<String, dynamic>.from(rawSession),
          )
        : throw const FormatException('Missing session in transcript JSON');
    final rawTurns = map['turns'];
    final turns = rawTurns is List
        ? rawTurns
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (Map<dynamic, dynamic> m) =>
                    AgentSavedTurnModel.fromJson(Map<String, dynamic>.from(m)),
              )
              .toList(growable: false)
        : const <AgentSavedTurnModel>[];
    return AgentSessionTranscriptModel(
      session: session,
      turns: turns,
      truncated: map['truncated'] == true,
    );
  }

  final AgentSessionSummaryModel session;
  final List<AgentSavedTurnModel> turns;
  final bool truncated;
}

@immutable
class AgentSessionCleanupResultModel {
  const AgentSessionCleanupResultModel({
    this.deletedSessionIds = const <String>[],
    this.skippedRunningSessionIds = const <String>[],
    this.deletedSnapshotIds = const <String>[],
    this.retainedSharedSnapshotIds = const <String>[],
  });

  factory AgentSessionCleanupResultModel.fromJsonString(String rawJson) {
    final decoded = jsonDecode(rawJson);
    if (decoded is! Map) return const AgentSessionCleanupResultModel();
    final map = Map<String, dynamic>.from(decoded);
    return AgentSessionCleanupResultModel(
      deletedSessionIds: _stringList(map['deleted_session_ids']),
      skippedRunningSessionIds: _stringList(map['skipped_running_session_ids']),
      deletedSnapshotIds: _stringList(map['deleted_snapshot_ids']),
      retainedSharedSnapshotIds: _stringList(
        map['retained_shared_snapshot_ids'],
      ),
    );
  }

  final List<String> deletedSessionIds;
  final List<String> skippedRunningSessionIds;
  final List<String> deletedSnapshotIds;
  final List<String> retainedSharedSnapshotIds;
}

/// 按 gateway 实例隔离的轻量 CLI 配置缓存与跨组件变更通知器。
/// 使用 [Expando] 确保生产单网关跨页面即时同步，同时避免测试间共享 `appDataDir` 串扰。
class CliAgentsConfigStore {
  CliAgentsConfigStore._();

  static final Expando<Map<String, CliAgentsConfigModel>> _caches =
      Expando<Map<String, CliAgentsConfigModel>>('cliAgentsConfigCaches');
  static final Expando<ChangeNotifier> _notifiers = Expando<ChangeNotifier>(
    'cliAgentsConfigNotifiers',
  );

  static Map<String, CliAgentsConfigModel> _cacheFor(YggEngineGateway gateway) {
    return _caches[gateway] ??= <String, CliAgentsConfigModel>{};
  }

  static ChangeNotifier notifierFor(YggEngineGateway gateway) {
    return _notifiers[gateway] ??= ChangeNotifier();
  }

  static String _key(String appDataDir) => appDataDir.trim();

  static CliAgentsConfigModel? peek(
    YggEngineGateway gateway,
    String appDataDir,
  ) {
    final key = _key(appDataDir);
    if (key.isEmpty) return null;
    return _cacheFor(gateway)[key];
  }

  static Future<CliAgentsConfigModel> load(
    YggEngineGateway gateway,
    String appDataDir, {
    bool notify = true,
  }) async {
    final key = _key(appDataDir);
    if (key.isEmpty) return CliAgentsConfigModel.defaults();
    try {
      final raw = await gateway.cliAgentLoadConfig(appDataDir: key);
      final parsed = CliAgentsConfigModel.fromJsonString(raw);
      final cache = _cacheFor(gateway);
      final changed = cache[key] != parsed;
      cache[key] = parsed;
      if (notify && changed) {
        // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
        notifierFor(gateway).notifyListeners();
      }
      return parsed;
    } catch (_) {
      return _cacheFor(gateway)[key] ?? CliAgentsConfigModel.defaults();
    }
  }

  static Future<void> save(
    YggEngineGateway gateway,
    String appDataDir,
    CliAgentsConfigModel config,
  ) async {
    final key = _key(appDataDir);
    if (key.isEmpty) return;
    _cacheFor(gateway)[key] = config;
    // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
    notifierFor(gateway).notifyListeners();
    await gateway.cliAgentSaveConfig(
      appDataDir: key,
      configJson: config.toJsonString(),
    );
  }

  /// 将连接测试或会话握手返回的模型与思考档位并入对应槽位缓存，若有变更则保存。
  static Future<CliAgentsConfigModel> mergeCachedControls(
    YggEngineGateway gateway,
    String appDataDir, {
    required CliRoleSlot slot,
    required Iterable<String> modelIds,
    required Iterable<String> thoughtLevelIds,
    bool replace = false,
  }) async {
    final current =
        peek(gateway, appDataDir) ?? await load(gateway, appDataDir, notify: false);
    final profile = slot == CliRoleSlot.primary
        ? current.primaryCli
        : current.bookkeeperCli;
    final nextModels = replace
        ? _stringList(modelIds.toList())
        : _mergeUniqueStrings(profile.cachedModels, modelIds);
    final nextLevels = replace
        ? _stringList(thoughtLevelIds.toList())
        : _mergeUniqueStrings(profile.cachedThoughtLevels, thoughtLevelIds);
    final nextProfile = profile.copyWith(
      cachedModels: nextModels,
      cachedThoughtLevels: nextLevels,
    );
    if (nextProfile == profile) return current;
    final nextConfig = slot == CliRoleSlot.primary
        ? current.copyWith(primaryCli: nextProfile)
        : current.copyWith(bookkeeperCli: nextProfile);
    await save(gateway, appDataDir, nextConfig);
    return nextConfig;
  }
}

@immutable
class ResolvedRoleTarget {
  const ResolvedRoleTarget({
    required this.slot,
    required this.backend,
    required this.apiProfile,
    required this.cliProfile,
  });

  final CliRoleSlot slot;
  final String backend;
  final ModelProfile apiProfile;
  final CliAgentProfileModel cliProfile;

  bool get isCli => backend == kCliBackendCli;
}

bool _isApiProfileConfigured(ModelProfile profile) =>
    profile.baseUrl.trim().isNotEmpty && profile.model.trim().isNotEmpty;

/// 统一解析指定角色槽位（主力 / 后台）当前生效的真实槽位、后端与配置对象。
/// 未开启独立后台模型时，后台模型自动跟随主力模型（含桌面 `cli` 后端）。
ResolvedRoleTarget resolveRoleTarget({
  required AppSettings settings,
  CliAgentsConfigModel? cliConfig,
  CliRoleSlot role = CliRoleSlot.primary,
  required bool isDesktop,
}) {
  final effectiveCliConfig = cliConfig ?? CliAgentsConfigModel.defaults();
  final primaryIsCli = isDesktop && effectiveCliConfig.isPrimaryCli;
  final primaryTarget = ResolvedRoleTarget(
    slot: CliRoleSlot.primary,
    backend: primaryIsCli ? kCliBackendCli : kCliBackendApi,
    apiProfile: settings.primaryModel,
    cliProfile: effectiveCliConfig.primaryCli,
  );
  if (role == CliRoleSlot.primary || !settings.separateBookkeeper) {
    return primaryTarget;
  }
  if (isDesktop && effectiveCliConfig.isBookkeeperCli) {
    return ResolvedRoleTarget(
      slot: CliRoleSlot.bookkeeper,
      backend: kCliBackendCli,
      apiProfile: settings.bookkeeperModel,
      cliProfile: effectiveCliConfig.bookkeeperCli,
    );
  }
  if (_isApiProfileConfigured(settings.bookkeeperModel)) {
    return ResolvedRoleTarget(
      slot: CliRoleSlot.bookkeeper,
      backend: kCliBackendApi,
      apiProfile: settings.bookkeeperModel,
      cliProfile: effectiveCliConfig.bookkeeperCli,
    );
  }
  return primaryTarget;
}

/// 统一判断指定角色槽位是否已完成可用配置（桌面 CLI 模式下无需 API URL / API Key）。
bool isRoleModelConfigured({
  required AppSettings settings,
  CliAgentsConfigModel? cliConfig,
  CliRoleSlot role = CliRoleSlot.primary,
  required bool isDesktop,
}) {
  final target = resolveRoleTarget(
    settings: settings,
    cliConfig: cliConfig,
    role: role,
    isDesktop: isDesktop,
  );
  if (target.isCli) {
    return target.cliProfile.isConfigured;
  }
  return _isApiProfileConfigured(target.apiProfile);
}

/// 供界面徽标或确认提示展示当前生效模型名称。
String roleModelDisplayLabel({
  required AppSettings settings,
  CliAgentsConfigModel? cliConfig,
  CliRoleSlot role = CliRoleSlot.primary,
  required bool isDesktop,
}) {
  final target = resolveRoleTarget(
    settings: settings,
    cliConfig: cliConfig,
    role: role,
    isDesktop: isDesktop,
  );
  if (target.isCli) {
    final preset = cliPresetDisplayName(target.cliProfile.presetId);
    final model = target.cliProfile.model.trim();
    return model.isNotEmpty ? '$preset ($model)' : preset;
  }
  return target.apiProfile.model.trim();
}

/// 全链路 7 处生成入口共用的 `LlmStreamRequest` 构造方法：
/// - 桌面端选用 `cli` 时路由至 `ygg-cli://primary` 或 `ygg-cli://bookkeeper` 并附带 `x-ygg-app-data-dir`（空目录时回退 `x-ygg-cli-profile-json`）；
/// - 其余情况保持原有 `ModelProfile` API 请求构造完全不变。
LlmStreamRequest buildRoleLlmStreamRequest({
  required String requestId,
  required AppSettings settings,
  CliAgentsConfigModel? cliConfig,
  String appDataDir = '',
  CliRoleSlot role = CliRoleSlot.primary,
  required bool isDesktop,
  required List<LlmMessage> messages,
  double? temperature,
  LlmResponseMode responseMode = LlmResponseMode.text,
  String? jsonSchemaName,
  String? jsonSchemaJson,
  String? sessionId,
}) {
  final target = resolveRoleTarget(
    settings: settings,
    cliConfig: cliConfig,
    role: role,
    isDesktop: isDesktop,
  );
  if (target.isCli) {
    final slotName = target.slot == CliRoleSlot.bookkeeper
        ? 'bookkeeper'
        : 'primary';
    final trimmedAppDataDir = appDataDir.trim();
    final extraHeaders = trimmedAppDataDir.isNotEmpty
        ? <(String, String)>[(kCliHeaderAppDataDir, trimmedAppDataDir)]
        : <(String, String)>[
            (kCliHeaderProfileJson, target.cliProfile.toJsonString()),
          ];
    final effort = target.cliProfile.thoughtLevel.trim();
    return LlmStreamRequest(
      requestId: requestId,
      endpointUrl: '$kCliEndpointPrefix$slotName',
      apiKey: '',
      model: target.cliProfile.model.trim(),
      messages: messages,
      temperature: temperature ?? target.apiProfile.temperature,
      maxTokens: target.apiProfile.maxTokens,
      reasoningEffort: effort.isEmpty ? null : effort,
      responseMode: responseMode,
      jsonSchemaName: jsonSchemaName,
      jsonSchemaJson: jsonSchemaJson,
      extraHeaders: extraHeaders,
    );
  }
  final trimmedSessionId = sessionId?.trim() ?? '';
  return LlmStreamRequest(
    requestId: requestId,
    endpointUrl: target.apiProfile.baseUrl.trim(),
    apiKey: target.apiProfile.apiKey.trim(),
    model: target.apiProfile.model.trim(),
    messages: messages,
    temperature: temperature ?? target.apiProfile.temperature,
    maxTokens: target.apiProfile.maxTokens,
    reasoningEffort: target.apiProfile.reasoningEffort,
    responseMode: responseMode,
    jsonSchemaName: jsonSchemaName,
    jsonSchemaJson: jsonSchemaJson,
    extraHeaders: trimmedSessionId.isNotEmpty
        ? <(String, String)>[('x-session-id', trimmedSessionId)]
        : const <(String, String)>[],
  );
}
