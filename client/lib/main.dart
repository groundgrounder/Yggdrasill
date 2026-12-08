import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:path_provider/path_provider.dart';

import 'app.dart';
import 'bridge/ygg_bridge.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  LucideIcons.forceCompileTimeTreeShaking();
  await FrbYggEngineGateway.ensureInitialized();
  final supportDir = await getApplicationSupportDirectory();
  runApp(
    YggdrasillApp(
      gateway: FrbYggEngineGateway(),
      appDataDir: supportDir.path,
    ),
  );
}
