import 'dart:convert';

class WebDavConfig {
  const WebDavConfig({
    this.enabled = false,
    this.endpointUrl = '',
    this.username = '',
    this.password = '',
    this.passphrase = '',
    this.encryptWorks = false,
    this.syncOnStartup = false,
    this.lastSyncAt,
    this.lastSyncSummary,
  });

  factory WebDavConfig.fromJson(String text) {
    final json = jsonDecode(text) as Map<String, dynamic>;
    return WebDavConfig(
      enabled: json['enabled'] == true,
      endpointUrl: json['endpoint_url'] as String? ?? '',
      username: json['username'] as String? ?? '',
      password: json['password'] as String? ?? '',
      passphrase: json['passphrase'] as String? ?? '',
      encryptWorks: json['encrypt_works'] == true,
      syncOnStartup: json['sync_on_startup'] == true,
      lastSyncAt: json['last_sync_at'] as String?,
      lastSyncSummary: json['last_sync_summary'] as String?,
    );
  }

  final bool enabled;
  final String endpointUrl;
  final String username;
  final String password;
  final String passphrase;
  final bool encryptWorks;
  final bool syncOnStartup;
  final String? lastSyncAt;
  final String? lastSyncSummary;

  bool get configured => enabled && endpointUrl.trim().isNotEmpty;

  WebDavConfig copyWith({
    String? endpointUrl,
    String? username,
    String? password,
    String? passphrase,
    bool? encryptWorks,
    bool? syncOnStartup,
  }) {
    final url = endpointUrl ?? this.endpointUrl;
    final user = username ?? this.username;
    final sameAccount = url == this.endpointUrl && user == this.username;
    return WebDavConfig(
      enabled: endpointUrl == null ? enabled : url.trim().isNotEmpty,
      endpointUrl: url,
      username: user,
      password: password ?? this.password,
      passphrase: passphrase ?? this.passphrase,
      encryptWorks: encryptWorks ?? this.encryptWorks,
      syncOnStartup: syncOnStartup ?? this.syncOnStartup,
      lastSyncAt: sameAccount ? lastSyncAt : null,
      lastSyncSummary: sameAccount ? lastSyncSummary : null,
    );
  }

  String toJson() => jsonEncode({
    'enabled': enabled,
    'endpoint_url': endpointUrl.trim(),
    'username': username,
    'password': password,
    'passphrase': passphrase,
    'encrypt_works': encryptWorks,
    'sync_on_startup': syncOnStartup,
  });
}

class SyncProgress {
  const SyncProgress({
    required this.phase,
    this.label,
    this.completed = 0,
    this.total = 0,
  });

  factory SyncProgress.fromMap(Map<String, dynamic> json) => SyncProgress(
    phase: json['phase'] as String? ?? 'connecting',
    label: json['label'] as String?,
    completed: (json['completed'] as num?)?.toInt() ?? 0,
    total: (json['total'] as num?)?.toInt() ?? 0,
  );

  final String phase;
  final String? label;
  final int completed;
  final int total;
}

class SyncConflict {
  const SyncConflict({required this.path, this.workId, this.copyPath});

  factory SyncConflict.fromJson(Map<String, dynamic> json) => SyncConflict(
    path: json['path'] as String,
    workId: json['work_id'] as String?,
    copyPath: json['copy_path'] as String?,
  );

  final String path;
  final String? workId;
  final String? copyPath;
}

class SyncRunReport {
  const SyncRunReport({
    required this.uploaded,
    required this.downloaded,
    required this.deleted,
    required this.conflicts,
    required this.settingsSynced,
    required this.syncedWorks,
    required this.completedAt,
    required this.summary,
  });

  factory SyncRunReport.fromJson(String text) =>
      SyncRunReport.fromMap(jsonDecode(text) as Map<String, dynamic>);

  factory SyncRunReport.fromMap(Map<String, dynamic> json) => SyncRunReport(
    uploaded: json['uploaded'] as int,
    downloaded: json['downloaded'] as int,
    deleted: json['deleted'] as int,
    conflicts: (json['conflicts'] as List<dynamic>)
        .cast<Map<String, dynamic>>()
        .map(SyncConflict.fromJson)
        .toList(growable: false),
    settingsSynced: json['settings_synced'] as bool,
    syncedWorks: json['synced_works'] as int,
    completedAt: json['completed_at'] as String,
    summary: json['summary'] as String,
  );

  final int uploaded;
  final int downloaded;
  final int deleted;
  final List<SyncConflict> conflicts;
  final bool settingsSynced;
  final int syncedWorks;
  final String completedAt;
  final String summary;
}

class CloudBackup {
  const CloudBackup({required this.name, this.size, this.modifiedAt});

  factory CloudBackup.fromJson(Map<String, dynamic> json) => CloudBackup(
    name: json['name'] as String,
    size: json['size'] as int?,
    modifiedAt: json['modified_at'] as String?,
  );

  final String name;
  final int? size;
  final String? modifiedAt;
}
