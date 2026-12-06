import 'package:flutter/material.dart';

import 'app.dart';
import 'bridge/ygg_bridge.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await FrbYggEngineGateway.ensureInitialized();
  runApp(YggdrasillApp(gateway: FrbYggEngineGateway()));
}
