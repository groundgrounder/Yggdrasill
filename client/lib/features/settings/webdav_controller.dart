import 'dart:async';
import 'dart:convert';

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
  SyncProgress? progress;
  String? runError;
  bool configuredLoaded = false;
  bool configurationFailed = false;
  bool isSyncing = false;
  bool isCancelling = false;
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

  Future<SyncRunReport> syncNow({bool forceUnlock = false}) async {
    if (isSyncing) throw StateError('sync_local_busy');
    isSyncing = true;
    isCancelling = false;
    progress = const SyncProgress(phase: 'connecting');
    runError = null;
    _notify();
    try {
      await _flushForOperation();
      if (config.passphrase.trim().isEmpty) {
        throw StateError('sync_passphrase_required');
      }
      final next = await gateway.syncRun(
        appDataDir,
        forceUnlock: forceUnlock,
        onProgress: (SyncProgress nextProgress) {
          progress = nextProgress;
          _notify();
        },
      );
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
      isCancelling = false;
      progress = null;
      _notify();
    }
  }

  /// 主动请求中止当前同步，等待后台释放云端锁并收敛状态。
  Future<void> cancelSync() async {
    if (!isSyncing || isCancelling) return;
    isCancelling = true;
    _notify();
    try {
      await gateway.syncCancel(appDataDir);
    } catch (_) {
      // 取消请求本身异常不阻断同步主流程收敛；若仍在进行则允许重试取消
      if (isSyncing) {
        isCancelling = false;
        _notify();
      }
    }
  }

  /// 经用户确认后显式携带 forceUnlock 触发同步，以接管异常残留的云端锁。
  Future<SyncRunReport> forceUnlockAndSync() => syncNow(forceUnlock: true);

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
  if (text.contains('sync_cancelled')) return l10n.webdavCancelled;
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
