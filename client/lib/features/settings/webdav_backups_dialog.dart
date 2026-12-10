import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/sync_models.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import 'webdav_controller.dart';

class WebDavBackupsDialog extends StatefulWidget {
  const WebDavBackupsDialog({super.key, required this.controller});

  final WebDavController controller;

  @override
  State<WebDavBackupsDialog> createState() => _WebDavBackupsDialogState();
}

class _WebDavBackupsDialogState extends State<WebDavBackupsDialog> {
  late Future<List<CloudBackup>> _backups;
  String? _restoring;
  Object? _restoreError;

  @override
  void initState() {
    super.initState();
    _backups = widget.controller.backups();
  }

  Future<void> _restore(CloudBackup backup) async {
    setState(() {
      _restoring = backup.name;
      _restoreError = null;
    });
    try {
      final world = await widget.controller.restore(backup.name);
      if (mounted) Navigator.of(context).pop(world.title);
    } catch (error) {
      if (mounted) {
        setState(() {
          _restoreError = error;
          _restoring = null;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return PopScope(
      canPop: _restoring == null,
      child: AlertDialog(
        key: const Key('webdav-backups-dialog'),
        icon: const Icon(YggIcons.cloudRestore),
        title: Text(l10n.webdavBackups),
        content: SizedBox(
          width: 510,
          child: FutureBuilder<List<CloudBackup>>(
            future: _backups,
            builder: (context, snapshot) {
              final error = snapshot.error;
              final backups = snapshot.data;
              if (error != null) {
                return Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(webDavError(l10n, error)),
                    TextButton(
                      onPressed: () => setState(
                        () => _backups = widget.controller.backups(),
                      ),
                      child: Text(l10n.commonRetry),
                    ),
                  ],
                );
              }
              if (backups == null) {
                return Text(l10n.webdavLoadingBackups);
              }
              if (backups.isEmpty) return Text(l10n.webdavBackupsEmpty);
              return Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(l10n.webdavBackupsDesc),
                  const SizedBox(height: YggSpacing.md),
                  Flexible(
                    child: ListView.separated(
                      shrinkWrap: true,
                      itemCount: backups.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: (context, index) {
                        final backup = backups[index];
                        final size = backup.size;
                        final modified = backup.modifiedAt;
                        return Padding(
                          padding: const EdgeInsets.symmetric(
                            vertical: YggSpacing.sm,
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(backup.name),
                                    Text(
                                      [
                                        if (size != null)
                                          l10n.webdavBackupSize(
                                            (size / 1024).toStringAsFixed(1),
                                          ),
                                        ?modified,
                                      ].join('    '),
                                      style: Theme.of(
                                        context,
                                      ).textTheme.labelSmall,
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(width: YggSpacing.sm),
                              TextButton(
                                onPressed: _restoring == null
                                    ? () => _restore(backup)
                                    : null,
                                child: Text(
                                  _restoring == backup.name
                                      ? l10n.webdavRestoring
                                      : l10n.webdavRestoreAction,
                                ),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
                  ),
                  if (_restoreError != null)
                    Text(
                      webDavError(l10n, _restoreError!),
                      style: TextStyle(color: context.yggTokens.semanticError),
                    ),
                ],
              );
            },
          ),
        ),
        actions: [
          TextButton(
            onPressed: _restoring == null
                ? () => Navigator.of(context).pop()
                : null,
            child: Text(l10n.commonCancel),
          ),
        ],
      ),
    );
  }
}
