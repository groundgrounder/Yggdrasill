import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/sync_models.dart';

class WebDavController extends ChangeNotifier {
  WebDavController({
    required this.gateway,
    required this.appDataDir,
    required this.reloadSettings,
  });

  final WebDavGateway gateway;
  final String appDataDir;
  final Future<AppSettings> Function() reloadSettings;

  WebDavConfig config = const WebDavConfig();
  AppSettings? syncedSettings;
  SyncRunReport? report;
  String? runError;
  bool configuredLoaded = false;
  bool configurationFailed = false;
  bool isSyncing = false;
  bool saveFailed = false;
  int worldRevision = 0;
  bool _disposed = false;
  bool _started = false;
  bool _dirty = false;
  Timer? _debounce;
  Future<void> _save = Future<void>.value();
  Future<void>? _loaded;

  Future<void> load() => _loaded ??= _load();

  Future<void> _load() async {
    try {
      config = await gateway.syncLoadConfig(appDataDir);
      final summary = config.lastSyncSummary;
      if (summary != null) {
        try {
          final status = jsonDecode(summary) as Map<String, dynamic>;
          runError = status['error'] as String?;
          if (runError == null) report = SyncRunReport.fromMap(status);
        } catch (_) {
          // 忽略损坏的最近同步摘要 JSON，不阻断整个同步设置卡片加载
          runError = null;
          report = null;
        }
      }
    } catch (_) {
      configurationFailed = true;
    }
    configuredLoaded = true;
    _notify();
  }

  Future<void> startWhenReady() async {
    if (_started) return;
    _started = true;
    await load();
    if (_disposed || !config.configured || !config.syncOnStartup) return;
    try {
      await syncNow();
    } catch (_) {
      // The settings card exposes the same status as a manual run.
    }
  }

  void change(WebDavConfig next) {
    if (next.endpointUrl != config.endpointUrl ||
        next.username != config.username) {
      report = null;
      runError = null;
    }
    config = next;
    _dirty = true;
    saveFailed = false;
    _debounce?.cancel();
    _debounce = Timer(
      const Duration(milliseconds: 380),
      () => unawaited(flush()),
    );
    _notify();
  }

  Future<void> flush() {
    _debounce?.cancel();
    if (_dirty) {
      final snapshot = config;
      _dirty = false;
      _save = _save.then((_) async {
        try {
          await gateway.syncSaveConfig(appDataDir, snapshot);
          saveFailed = false;
        } catch (_) {
          saveFailed = true;
          _dirty = true;
        }
        _notify();
      });
    }
    return _save;
  }

  Future<void> _flushForOperation() async {
    await flush();
    if (saveFailed) throw StateError('sync_local_write_failed');
    if (!config.configured) throw StateError('sync_not_enabled');
  }

  Future<void> testConnection() async {
    await _flushForOperation();
    await gateway.syncTestConnection(appDataDir);
  }

  Future<SyncRunReport> syncNow() async {
    if (isSyncing) throw StateError('sync_local_busy');
    isSyncing = true;
    runError = null;
    _notify();
    try {
      await _flushForOperation();
      if (config.passphrase.trim().isEmpty) {
        throw StateError('sync_passphrase_required');
      }
      final next = await gateway.syncRun(appDataDir);
      report = next;
      syncedSettings = await reloadSettings();
      worldRevision++;
      return next;
    } catch (err) {
      runError = err.toString();
      report = null;
      rethrow;
    } finally {
      isSyncing = false;
      _notify();
    }
  }

  /// 写入一次性强制解锁标记后立刻触发同步，供异常残留云端锁场景经用户确认后接管。
  Future<SyncRunReport> forceUnlockAndSync() async {
    try {
      final dir = Directory(appDataDir);
      if (dir.existsSync()) {
        final marker = File(
          '$appDataDir${Platform.pathSeparator}.webdav_force_unlock',
        );
        marker.writeAsStringSync('force_unlock');
      }
    } catch (_) {
      // 测试虚拟路径或无写入权限时仍允许继续交由同步后端处理
    }
    return syncNow();
  }

  Future<String> backup({String? workId, String? localRoot}) async {
    await _flushForOperation();
    return gateway.syncBackupWork(
      appDataDir,
      workId: workId,
      localRoot: localRoot,
    );
  }

  Future<List<CloudBackup>> backups() async {
    await _flushForOperation();
    return gateway.syncListBackups(appDataDir);
  }

  Future<WorldMeta> restore(String name) async {
    final world = await gateway.syncRestoreBackup(appDataDir, name);
    worldRevision++;
    _notify();
    return world;
  }

  Future<WorldMeta> convert(String rootPath) async {
    final world = await gateway.storageConvertLocalToManaged(
      appDataDir,
      rootPath,
    );
    worldRevision++;
    _notify();
    return world;
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _debounce?.cancel();
    unawaited(flush());
    super.dispose();
  }
}

class WebDavScope extends InheritedNotifier<WebDavController> {
  const WebDavScope({
    super.key,
    required WebDavController controller,
    required super.child,
  }) : super(notifier: controller);

  static WebDavController? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<WebDavScope>()?.notifier;
}

String webDavError(AppLocalizations l10n, Object error) {
  final text = error.toString();
  final code = RegExp(r'sync_webdav_http:(\d{3})').firstMatch(text)?.group(1);
  if (code != null) return l10n.webdavHttpError(code);
  if (text.contains('sync_passphrase_required')) {
    return l10n.webdavNeedPassphrase;
  }
  if (text.contains('sync_authentication_failed')) {
    return l10n.webdavAuthenticationFailed;
  }
  if (text.contains('sync_endpoint_invalid')) return l10n.webdavBadEndpoint;
  if (text.contains('sync_not_enabled')) return l10n.webdavNeedEndpoint;
  if (text.contains('sync_network_failed')) return l10n.webdavNetworkFailed;
  if (text.contains('sync_remote_busy')) return l10n.webdavRemoteBusy;
  if (text.contains('sync_local_busy')) return l10n.webdavLocalBusy;
  if (text.contains('sync_local_changed')) return l10n.webdavLocalChanged;
  if (text.contains('sync_local_write_failed')) {
    return l10n.webdavConfigSaveFailed;
  }
  if (text.contains('sync_remote_') || text.contains('sync_encryption_')) {
    return l10n.webdavInvalidData;
  }
  return l10n.webdavOperationFailed;
}
