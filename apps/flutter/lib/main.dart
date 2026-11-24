import 'dart:async';
import 'dart:io';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:dynamic_color/dynamic_color.dart';
import 'package:flutter/material.dart';
import 'package:home_widget/home_widget.dart';
import 'package:http/http.dart' as http;

import 'app/deps.dart';
import 'app/platform.dart';
import 'app/router.dart';
import 'app/theme.dart';
import 'collectors/health/health_channel.dart';
import 'collectors/screen_time/usage_channel.dart';
import 'core/api.dart';
import 'core/config.dart';
import 'core/db.dart';
import 'habits/habits_repo.dart';
import 'sync/background.dart';
import 'widgets/widget_actions.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final db = AppDb.open();
  final client = http.Client();
  final configs = ConfigStore();
  final habits = HabitsRepo(
    db: db,
    kv: DbKv(db),
    api: () async {
      final c = await configs.load();
      return c == null ? null : Api(c, client: client);
    },
    now: DateTime.now,
  );
  final deps = AppDeps(
    configs: configs,
    client: client,
    kv: DbKv(db),
    sync: DbSyncService(db, client, habits: habits),
    usage: const UsageChannel(),
    health: const HealthChannel(),
    onFirstSetup: scheduleBackgroundSync,
    onDisconnect: cancelBackgroundSync,
    now: DateTime.now,
    habits: habits,
    initialWidgetUri: Platform.isAndroid ? HomeWidget.initiallyLaunchedFromHomeWidget : null,
    widgetUris: Platform.isAndroid ? HomeWidget.widgetClicked : null,
    platform: hostPlatform,
    networkUp: Connectivity().onConnectivityChanged.map((r) => r.any((c) => c != ConnectivityResult.none)).distinct().where((up) => up),
  );
  if (Platform.isAndroid) {
    // The widgets' buttons run in the background; the widgets show what the app shows, after every tap and refresh.
    await HomeWidget.registerInteractivityCallback(widgetBackgroundCallback);
    habits.view().listen((_) => unawaited(publishWidgets(habits, const HomeWidgetSink()).catchError((_) {})));
  }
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
        title: 'Hearth',
        debugShowCheckedModeBanner: false,
        theme: buildTheme(Brightness.light, light),
        darkTheme: buildTheme(Brightness.dark, dark),
        themeMode: ThemeMode.system,
        home: home,
      ),
    );
  }
}
