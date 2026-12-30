import 'dart:async';

import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/sync_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import 'webdav_backups_dialog.dart';
import 'webdav_controller.dart';

String syncResult(AppLocalizations l10n, SyncRunReport report) {
  final counts = l10n.webdavObjects(
    report.syncedWorks,
    report.uploaded,
    report.downloaded,
    report.deleted,
  );
  return report.conflicts.isEmpty
      ? counts
      : '$counts ${l10n.webdavConflictCount(report.conflicts.length)}';
}

void _notify(BuildContext context, String message) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
}

Future<void> backupToCloud(
  BuildContext context,
  WebDavController controller, {
  String? workId,
  String? localRoot,
}) async {
  final l10n = AppLocalizations.of(context)!;
  if (!controller.config.configured) {
    _notify(context, l10n.webdavNeedEndpoint);
    return;
  }
  final approved = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      icon: const Icon(YggIcons.cloudBackup),
      title: Text(l10n.webdavBackupAction),
      content: Text(l10n.webdavBackupConfirmDesc),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(false),
          child: Text(l10n.commonCancel),
        ),
        FilledButton(
          onPressed: () => Navigator.of(context).pop(true),
          child: Text(l10n.commonConfirm),
        ),
      ],
    ),
  );
  if (approved != true || !context.mounted) return;
  try {
    final name = await controller.backup(workId: workId, localRoot: localRoot);
    if (context.mounted) _notify(context, l10n.webdavBackupCreated(name));
  } catch (err) {
    if (context.mounted) _notify(context, webDavError(l10n, err));
  }
}

class WebDavSyncButton extends StatelessWidget {
  const WebDavSyncButton({super.key, this.desktop = false});

  final bool desktop;

  @override
  Widget build(BuildContext context) {
    final controller = WebDavScope.maybeOf(context);
    if (controller == null || !controller.config.configured) {
      return const SizedBox.shrink();
    }
    final l10n = AppLocalizations.of(context)!;
    if (controller.isSyncing) {
      return Tooltip(
        message: l10n.webdavRunning,
        child: SizedBox(
          width: desktop ? 28 : 48,
          child: const Center(child: _Spinner()),
        ),
      );
    }
    Future<void> sync() async {
      try {
        final report = await controller.syncNow();
        if (context.mounted) _notify(context, syncResult(l10n, report));
      } catch (err) {
        if (context.mounted) _notify(context, webDavError(l10n, err));
      }
    }

    return desktop
        ? YggChromeIconButton(
            key: const Key('webdav-quick-sync'),
            icon: YggIcons.cloudSync,
            tooltip: l10n.webdavSyncNow,
            onPressed: sync,
          )
        : IconButton(
            key: const Key('webdav-quick-sync'),
            icon: const Icon(YggIcons.cloudSync, size: 19),
            tooltip: l10n.webdavSyncNow,
            onPressed: sync,
          );
  }
}

class WebDavSettingsCard extends StatefulWidget {
  const WebDavSettingsCard({
    super.key,
    required this.controller,
    required this.beforeSync,
  });

  final WebDavController controller;
  final Future<void> Function() beforeSync;

  @override
  State<WebDavSettingsCard> createState() => _WebDavSettingsCardState();
}

class _WebDavSettingsCardState extends State<WebDavSettingsCard> {
  bool _obscurePassword = true;
  bool _obscurePassphrase = true;
  bool _testing = false;
  bool _conflictsExpanded = false;
  String? _connectionNotice;

  Future<void> _test() async {
    setState(() {
      _testing = true;
      _connectionNotice = null;
    });
    final l10n = AppLocalizations.of(context)!;
    try {
      await widget.controller.testConnection();
      if (mounted) setState(() => _connectionNotice = l10n.webdavConnected);
    } catch (err) {
      if (mounted) setState(() => _connectionNotice = webDavError(l10n, err));
    } finally {
      if (mounted) setState(() => _testing = false);
    }
  }

  Future<void> _sync() async {
    final l10n = AppLocalizations.of(context)!;
    try {
      await widget.beforeSync();
      if (!mounted) return;
      await widget.controller.syncNow();
    } catch (err) {
      if (mounted) _notify(context, webDavError(l10n, err));
    }
  }

  Future<void> _forceUnlockAndSync() async {
    final l10n = AppLocalizations.of(context)!;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: Text(l10n.webdavForceUnlockConfirmTitle),
        content: Text(l10n.webdavForceUnlockConfirmBody),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            key: const Key('webdav-force-unlock-confirm-btn'),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(l10n.commonConfirm),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      await widget.beforeSync();
      if (!mounted) return;
      await widget.controller.forceUnlockAndSync();
    } catch (err) {
      if (mounted) _notify(context, webDavError(l10n, err));
    }
  }

  Future<void> _backups() async {
    final title = await showDialog<String>(
      context: context,
      builder: (_) => WebDavBackupsDialog(controller: widget.controller),
    );
    if (mounted && title != null) {
      _notify(context, AppLocalizations.of(context)!.webdavRestored(title));
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final controller = widget.controller;
    final config = controller.config;
    final busy = controller.isSyncing || _testing;
    final report = controller.report;
    final runError = controller.runError;
    final at = report?.completedAt ?? config.lastSyncAt;

    Widget secretField({
      required Key key,
      required String label,
      required String value,
      required bool obscure,
      required VoidCallback toggle,
      required ValueChanged<String> onChanged,
      String? helper,
    }) => Padding(
      padding: const EdgeInsets.only(top: YggSpacing.md),
      child: TextFormField(
        key: key,
        initialValue: value,
        enabled: !busy,
        obscureText: obscure,
        autocorrect: false,
        enableSuggestions: false,
        onChanged: onChanged,
        decoration: InputDecoration(
          labelText: label,
          helperText: helper,
          helperMaxLines: 2,
          suffixIcon: IconButton(
            icon: Icon(obscure ? YggIcons.preview : YggIcons.eyeOff, size: 17),
            tooltip: obscure ? l10n.webdavShowSecret : l10n.webdavHideSecret,
            onPressed: toggle,
          ),
        ),
      ),
    );

    return YggCard(
      key: const Key('webdav-settings-card'),
      padding: const EdgeInsets.all(YggSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Icon(YggIcons.cloudSync, size: 19),
              const SizedBox(width: YggSpacing.sm),
              Text(
                l10n.webdavTitle,
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ],
          ),
          const SizedBox(height: YggSpacing.md),
          if (!controller.configuredLoaded)
            const Align(
              alignment: AlignmentDirectional.centerStart,
              child: _Spinner(),
            )
          else if (controller.configurationFailed)
            Text(l10n.webdavConfigReadFailed)
          else ...[
            LayoutBuilder(
              builder: (context, constraints) {
                final address = TextFormField(
                  key: const Key('webdav-endpoint'),
                  initialValue: config.endpointUrl,
                  enabled: !busy,
                  keyboardType: TextInputType.url,
                  autocorrect: false,
                  decoration: InputDecoration(
                    labelText: l10n.webdavEndpoint,
                    hintText: 'https://',
                  ),
                  onChanged: (value) => controller.change(
                    controller.config.copyWith(endpointUrl: value),
                  ),
                );
                final username = TextFormField(
                  key: const Key('webdav-username'),
                  initialValue: config.username,
                  enabled: !busy,
                  autocorrect: false,
                  decoration: InputDecoration(labelText: l10n.webdavUsername),
                  onChanged: (value) => controller.change(
                    controller.config.copyWith(username: value),
                  ),
                );
                if (constraints.maxWidth < 500) {
                  return Column(
                    children: [
                      address,
                      const SizedBox(height: YggSpacing.md),
                      username,
                    ],
                  );
                }
                return Row(
                  children: [
                    Expanded(flex: 2, child: address),
                    const SizedBox(width: YggSpacing.md),
                    Expanded(child: username),
                  ],
                );
              },
            ),
            Padding(
              padding: const EdgeInsets.only(top: YggSpacing.xs),
              child: Text(
                l10n.webdavEndpointDesc,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ),
            secretField(
              key: const Key('webdav-password'),
              label: l10n.webdavPassword,
              value: config.password,
              obscure: _obscurePassword,
              toggle: () =>
                  setState(() => _obscurePassword = !_obscurePassword),
              onChanged: (value) => controller.change(
                controller.config.copyWith(password: value),
              ),
            ),
            secretField(
              key: const Key('webdav-passphrase'),
              label: l10n.webdavPassphrase,
              value: config.passphrase,
              obscure: _obscurePassphrase,
              toggle: () =>
                  setState(() => _obscurePassphrase = !_obscurePassphrase),
              onChanged: (value) => controller.change(
                controller.config.copyWith(passphrase: value),
              ),
              helper: l10n.webdavPassphraseDesc,
            ),
            const SizedBox(height: YggSpacing.sm),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              key: const Key('webdav-startup'),
              title: Text(l10n.webdavStartup),
              value: config.syncOnStartup,
              onChanged: busy
                  ? null
                  : (value) => controller.change(
                      controller.config.copyWith(syncOnStartup: value),
                    ),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              key: const Key('webdav-encrypt-works'),
              title: Text(l10n.webdavEncryptWorks),
              subtitle: Text(l10n.webdavEncryptDesc),
              value: config.encryptWorks,
              onChanged: busy
                  ? null
                  : (value) => controller.change(
                      controller.config.copyWith(encryptWorks: value),
                    ),
            ),
            const Divider(),
            const SizedBox(height: YggSpacing.sm),
            Wrap(
              spacing: YggSpacing.sm,
              runSpacing: YggSpacing.sm,
              children: [
                OutlinedButton(
                  onPressed: busy || !config.configured ? null : _test,
                  child: _testing ? const _Spinner() : Text(l10n.webdavTest),
                ),
                FilledButton(
                  onPressed: busy || !config.configured ? null : _sync,
                  child: Text(
                    controller.isSyncing
                        ? l10n.webdavRunning
                        : l10n.webdavSyncNow,
                  ),
                ),
                if (controller.isSyncing)
                  OutlinedButton.icon(
                    key: const Key('webdav-cancel-sync-btn'),
                    onPressed: controller.isCancelling
                        ? null
                        : () => unawaited(controller.cancelSync()),
                    icon: const Icon(YggIcons.stop, size: 16),
                    label: Text(
                      controller.isCancelling
                          ? l10n.webdavCancelling
                          : l10n.webdavCancelAction,
                    ),
                  ),
                OutlinedButton.icon(
                  onPressed: busy || !config.configured ? null : _backups,
                  icon: const Icon(YggIcons.cloudRestore, size: 16),
                  label: Text(l10n.webdavBackups),
                ),
              ],
            ),
            if (controller.isSyncing) ...[
              const SizedBox(height: YggSpacing.md),
              _SyncProgressView(
                key: const Key('webdav-sync-progress'),
                progress: controller.progress,
              ),
            ],
            const SizedBox(height: YggSpacing.md),
            if (_connectionNotice != null) Text(_connectionNotice!),
            if (controller.saveFailed) Text(l10n.webdavConfigSaveFailed),
            Text(
              at == null
                  ? l10n.webdavNotSynced
                  : l10n.webdavLastRun(_time(context, at)),
              style: Theme.of(context).textTheme.labelMedium,
            ),
            if (runError != null) Text(webDavError(l10n, runError)),
            if (runError != null &&
                runError.contains('sync_remote_busy') &&
                !busy)
              Padding(
                padding: const EdgeInsets.only(top: YggSpacing.xs),
                child: Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: OutlinedButton(
                    key: const Key('webdav-force-unlock-btn'),
                    onPressed: _forceUnlockAndSync,
                    child: Text(l10n.webdavForceUnlockAction),
                  ),
                ),
              ),
            if (report != null) Text(syncResult(l10n, report)),
            if (report != null && report.conflicts.isNotEmpty)
              ExpansionTile(
                tilePadding: EdgeInsets.zero,
                childrenPadding: const EdgeInsets.only(bottom: YggSpacing.sm),
                title: Text(l10n.webdavConflictDetails),
                onExpansionChanged: (expanded) =>
                    setState(() => _conflictsExpanded = expanded),
                trailing: AnimatedRotation(
                  turns: _conflictsExpanded ? 0.5 : 0,
                  duration: const Duration(milliseconds: 180),
                  child: const Icon(YggIcons.chevronDown),
                ),
                children: [
                  for (final conflict in report.conflicts)
                    ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      title: Text(conflict.path),
                      subtitle: Text(
                        conflict.copyPath ?? l10n.webdavMergedConflict,
                      ),
                    ),
                ],
              ),
          ],
        ],
      ),
    );
  }

  String _time(BuildContext context, String iso) {
    final value = DateTime.tryParse(iso)?.toLocal();
    if (value == null) return iso;
    final material = MaterialLocalizations.of(context);
    return '${material.formatCompactDate(value)} ${material.formatTimeOfDay(TimeOfDay.fromDateTime(value), alwaysUse24HourFormat: true)}';
  }
}

class _SyncProgressView extends StatelessWidget {
  const _SyncProgressView({super.key, required this.progress});

  final SyncProgress? progress;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final current = progress ?? const SyncProgress(phase: 'connecting');
    final hasTotal = current.total > 0;
    final label = _stageLabel(l10n, current);
    final showTrailingCount =
        hasTotal &&
        current.phase != 'work' &&
        (current.phase == 'agent' || current.phase == 'norms');
    final textStyle = Theme.of(context).textTheme.labelMedium;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                label,
                style: textStyle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
            if (showTrailingCount) ...[
              const SizedBox(width: YggSpacing.sm),
              Text('${current.completed}/${current.total}', style: textStyle),
            ],
          ],
        ),
        const SizedBox(height: YggSpacing.xs),
        LinearProgressIndicator(
          value: hasTotal
              ? (current.completed / current.total).clamp(0.0, 1.0)
              : null,
        ),
      ],
    );
  }

  String _stageLabel(AppLocalizations l10n, SyncProgress current) {
    switch (current.phase) {
      case 'settings':
        return l10n.webdavStageSettings;
      case 'agent':
        return l10n.webdavStageAgent;
      case 'norms':
        return l10n.webdavStageNorms;
      case 'work':
        final title = current.label?.trim() ?? '';
        if (title.isNotEmpty && current.total > 0) {
          return l10n.webdavStageWorkCount(
            title,
            current.completed,
            current.total,
          );
        }
        if (title.isNotEmpty) {
          return l10n.webdavStageWork(title);
        }
        return l10n.webdavRunning;
      case 'works_parallel':
        final lines = (current.label ?? '').split('\n');
        final active = lines.isNotEmpty
            ? int.tryParse(lines.first.trim())
            : null;
        final title = lines.length > 1
            ? lines.sublist(1).join('\n').trim()
            : '';
        if (active != null &&
            active >= 2 &&
            title.isNotEmpty &&
            current.total > 0) {
          return l10n.webdavStageWorksParallel(
            title,
            active,
            current.completed,
            current.total,
          );
        }
        if (active != null && active <= 1 && title.isNotEmpty) {
          if (current.total > 0) {
            return l10n.webdavStageWorkCount(
              title,
              current.completed,
              current.total,
            );
          }
          return l10n.webdavStageWork(title);
        }
        return l10n.webdavRunning;
      case 'connecting':
      default:
        return l10n.webdavStageConnecting;
    }
  }
}

class _Spinner extends StatelessWidget {
  const _Spinner();

  @override
  Widget build(BuildContext context) => const SizedBox.square(
    dimension: 16,
    child: CircularProgressIndicator(strokeWidth: 2),
  );
}
