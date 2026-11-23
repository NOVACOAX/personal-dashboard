import 'package:dynamic_color/dynamic_color.dart';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import 'app/deps.dart';
import 'app/router.dart';
import 'app/theme.dart';
import 'collectors/health/health_channel.dart';
import 'collectors/screen_time/usage_channel.dart';
import 'core/config.dart';
import 'core/db.dart';
import 'sync/background.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final db = AppDb.open();
  final client = http.Client();
  final configs = ConfigStore();
  final deps = AppDeps(
    configs: configs,
    client: client,
    kv: DbKv(db),
    sync: DbSyncService(db, client),
    usage: const UsageChannel(),
    health: const HealthChannel(),
    onFirstSetup: scheduleBackgroundSync,
    onDisconnect: cancelBackgroundSync,
    now: DateTime.now,
  );
  // Already set up: make sure the hourly job is registered (keeps an existing one).
  if (await configs.load() != null) await scheduleBackgroundSync();
  runApp(PersonalDashboardApp(home: AppRoot(deps: deps)));
}

class PersonalDashboardApp extends StatelessWidget {
  const PersonalDashboardApp({super.key, required this.home});
  final Widget home;

  @override
  Widget build(BuildContext context) {
    return DynamicColorBuilder(
      builder: (light, dark) => MaterialApp(
        title: 'Dashboard',
        debugShowCheckedModeBanner: false,
        theme: buildTheme(Brightness.light, light),
        darkTheme: buildTheme(Brightness.dark, dark),
        themeMode: ThemeMode.system,
        home: home,
      ),
    );
  }
}
