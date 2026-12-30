import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../bridge/ygg_bridge.dart';

/// 应用级全局创作习惯（独立保存于 `<appDataDir>/creative_prefs.json`）。
@immutable
class CreativePrefsModel {
  const CreativePrefsModel({
    this.autoApproveGrowth = false,
    this.defaultLiving = true,
    this.defaultTurnOptions = true,
  });

  factory CreativePrefsModel.defaults() => const CreativePrefsModel();

  factory CreativePrefsModel.fromJson(Map<String, dynamic> json) {
    return CreativePrefsModel(
      autoApproveGrowth: json['auto_approve_growth'] == true,
      defaultLiving: json['default_living'] is bool
          ? json['default_living'] as bool
          : true,
      defaultTurnOptions: json['default_turn_options'] is bool
          ? json['default_turn_options'] as bool
          : true,
    );
  }

  factory CreativePrefsModel.fromJsonString(String rawJson) {
    final trimmed = rawJson.trim();
    if (trimmed.isEmpty) return CreativePrefsModel.defaults();
    final decoded = jsonDecode(trimmed);
    if (decoded is Map) {
      return CreativePrefsModel.fromJson(Map<String, dynamic>.from(decoded));
    }
    return CreativePrefsModel.defaults();
  }

  final bool autoApproveGrowth;
  final bool defaultLiving;
  final bool defaultTurnOptions;

  CreativePrefsModel copyWith({
    bool? autoApproveGrowth,
    bool? defaultLiving,
    bool? defaultTurnOptions,
  }) {
    return CreativePrefsModel(
      autoApproveGrowth: autoApproveGrowth ?? this.autoApproveGrowth,
      defaultLiving: defaultLiving ?? this.defaultLiving,
      defaultTurnOptions: defaultTurnOptions ?? this.defaultTurnOptions,
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'auto_approve_growth': autoApproveGrowth,
    'default_living': defaultLiving,
    'default_turn_options': defaultTurnOptions,
  };

  String toJsonString() => jsonEncode(toJson());

  @override
  bool operator ==(Object other) {
    return other is CreativePrefsModel &&
        other.autoApproveGrowth == autoApproveGrowth &&
        other.defaultLiving == defaultLiving &&
        other.defaultTurnOptions == defaultTurnOptions;
  }

  @override
  int get hashCode =>
      Object.hash(autoApproveGrowth, defaultLiving, defaultTurnOptions);
}

/// 按 gateway 实例隔离的轻量创作偏好缓存与跨组件变更通知器。
/// 使用 [Expando] 确保生产单网关跨页面即时同步，同时避免测试间共享 `appDataDir` 串扰。
class CreativePrefsStore {
  CreativePrefsStore._();

  static final Expando<Map<String, CreativePrefsModel>> _caches =
      Expando<Map<String, CreativePrefsModel>>('creativePrefsCaches');
  static final Expando<ChangeNotifier> _notifiers = Expando<ChangeNotifier>(
    'creativePrefsNotifiers',
  );

  static Map<String, CreativePrefsModel> _cacheFor(YggEngineGateway gateway) {
    return _caches[gateway] ??= <String, CreativePrefsModel>{};
  }

  static ChangeNotifier notifierFor(YggEngineGateway gateway) {
    return _notifiers[gateway] ??= ChangeNotifier();
  }

  static String _key(String appDataDir) => appDataDir.trim();

  static CreativePrefsModel? peek(
    YggEngineGateway gateway,
    String appDataDir,
  ) {
    final key = _key(appDataDir);
    if (key.isEmpty) return null;
    return _cacheFor(gateway)[key];
  }

  static Future<CreativePrefsModel> load(
    YggEngineGateway gateway,
    String appDataDir, {
    bool notify = true,
  }) async {
    final key = _key(appDataDir);
    if (key.isEmpty) return CreativePrefsModel.defaults();
    try {
      final raw = await gateway.storageLoadCreativePrefs(appDataDir: key);
      final parsed = CreativePrefsModel.fromJsonString(raw);
      final cache = _cacheFor(gateway);
      final changed = cache[key] != parsed;
      cache[key] = parsed;
      if (notify && changed) {
        // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
        notifierFor(gateway).notifyListeners();
      }
      return parsed;
    } catch (_) {
      return _cacheFor(gateway)[key] ?? CreativePrefsModel.defaults();
    }
  }

  static Future<CreativePrefsModel> save(
    YggEngineGateway gateway,
    String appDataDir,
    CreativePrefsModel prefs,
  ) async {
    final key = _key(appDataDir);
    if (key.isEmpty) return prefs;
    _cacheFor(gateway)[key] = prefs;
    // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
    notifierFor(gateway).notifyListeners();
    final raw = await gateway.storageSaveCreativePrefs(
      appDataDir: key,
      prefsJson: prefs.toJsonString(),
    );
    final saved = CreativePrefsModel.fromJsonString(raw);
    _cacheFor(gateway)[key] = saved;
    if (saved != prefs) {
      // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
      notifierFor(gateway).notifyListeners();
    }
    return saved;
  }
}
