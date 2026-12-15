import 'dart:async';
import 'dart:io';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:dynamic_color/dynamic_color.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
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
import 'mac/day_extras.dart';
import 'mac/mac_channel.dart';
import 'mac/helper.dart';
import 'mac/inbox_watcher.dart';
import 'mac/shell.dart';
import 'mac/mac_runtime.dart';
import 'mac/mac_widget_sink.dart';
import 'mac/presence.dart';
import 'mac/eye_breaks.dart';
import 'mac/reminder_listener.dart';
import 'mac/reminder_status.dart';
import 'mac/resign.dart';
import 'sync/background.dart';
import 'widgets/widget_actions.dart';
import 'widgets/widget_inbox.dart';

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
  final mac = Platform.isMacOS ? MacChannel() : null;
  final dayExtras = mac == null
      ? null
      : DayExtrasRepo(
          kv: DbKv(db),
          now: DateTime.now,
          api: () async {
            final c = await configs.load();
            return c == null ? null : Api(c, client: client);
          },
        );
  final networkUp = Connectivity().onConnectivityChanged.map((r) => r.any((c) => c != ConnectivityResult.none)).distinct().where((up) => up);
  final macSink = mac == null ? null : MacWidgetSink(mac, group: mac.appGroupDir);
  Future<Api?> dashboardApi() async {
    final c = await configs.load();
    return c == null ? null : Api(c, client: client);
  }

  // The Mac's reminders: its own ntfy topic, shown as notifications (stage 3 build 3). The ntfy login stays in the
  // login keychain, as the device token does.
  final listener = mac == null
      ? null
      : ReminderListener(
          api: dashboardApi,
          client: http.Client.new,
          channel: mac,
          kv: DbKv(db),
          secrets: const FlutterSecureStorage(mOptions: MacOsOptions(usesDataProtectionKeychain: false)),
          now: DateTime.now,
          log: hearthLog,
        );
  final reminderStatus = mac == null ? null : ReminderStatusRepo(api: dashboardApi, kv: DbKv(db));
  final eyeClock = mac == null ? null : EyeBreakClock(now: DateTime.now);
  final resignLock = ScriptLock();
  final resign = [
    if (mac != null)
      for (final app in resignApps())
        ResignJob(app: app, lock: resignLock, shell: const ProcessShell(), kv: DbKv(db), now: DateTime.now, channel: mac, repo: hearthRepo()),
  ];
  // The Mac widgets' taps: from the App Group's queue into the outbox, the same way as the iPhone's.
  Future<void> drainMacWidgets() async {
    final group = await mac?.appGroupDir();
    if (group != null && macSink != null) await WidgetInbox(group).drain(habits, macSink);
  }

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
    // home_widget has no Mac side: Hearth's own channel brings the Mac widgets' links (pd/mac, build 4).
    initialWidgetUri: mac?.initialUrl ?? HomeWidget.initiallyLaunchedFromHomeWidget,
    widgetUris: mac?.urls ?? HomeWidget.widgetClicked,
    drainWidgets: macSink != null
        ? drainMacWidgets
        : Platform.isIOS
        ? () async {
            final group = await appGroupDir();
            if (group != null) await WidgetInbox(group).drain(habits, const HomeWidgetSink());
          }
        : null,
    appGroup: mac?.appGroupDir ?? (Platform.isIOS ? appGroupDir : null),
    platform: hostPlatform,
    networkUp: networkUp,
    mac: mac,
    resign: resign,
    reminders: listener == null || reminderStatus == null || eyeClock == null
        ? null
        : MacReminders(listener: listener, status: reminderStatus, eyes: eyeClock),
    dayExtras: dayExtras,
    openWeb: mac == null ? null : (u) => unawaited(mac.openUrl(u)),
  );
  // Android: the widgets' buttons run Dart in the background. The iPhone's queue their taps in the App Group
  // instead (drainWidgets). Both show what the app shows, after every tap and refresh.
  if (Platform.isAndroid) await HomeWidget.registerInteractivityCallback(widgetBackgroundCallback);
  if (Platform.isAndroid || Platform.isIOS) {
    habits.view().listen((_) => unawaited(publishWidgets(habits, const HomeWidgetSink()).catchError((_) {})));
  }
  if (mac != null && macSink != null) {
    // The Mac widgets show Hearth's view of today and the day's extras, after every tap, refresh and sync.
    Future<void> publish() async => publishMacWidgets(habits, macSink, await dayExtras?.cached());
    habits.view().listen((_) => unawaited(publish().catchError((_) {})));
    dayExtras?.view().listen((_) => unawaited(publish().catchError((_) {})));
    // A widget tap reaches the dashboard within seconds while Hearth runs; taps made while it wasn't go now.
    // Never in the way of the window: a failure here only delays taps to the next sync.
    unawaited(() async {
      try {
        final group = await mac.appGroupDir();
        if (group != null) await InboxWatcher(group, drainMacWidgets).start();
      } catch (e) {
        debugPrint('Hearth: widget queue watcher: $e');
      }
    }());
  }
  // The Mac has no WorkManager: Hearth itself keeps running (a login item with no window) and syncs on a timer.
  if (mac != null) {
    unawaited(MacRuntime(
      channel: mac,
      sync: () async {
        final c = await configs.load();
        if (c == null) return true;
        final report = await deps.sync.syncNow(c);
        await dayExtras?.refresh();
        return !report.offline;
      },
      drainWidgets: drainMacWidgets,
      now: DateTime.now,
      quickJobs: [HabitsRefreshJob(habits, log: hearthLog), ?reminderStatus, if (listener != null) ReminderClearJob(listener)],
      onTick: [
        if (eyeClock != null && reminderStatus != null)
          EyeBreakJob(
            channel: mac,
            clock: eyeClock,
            status: reminderStatus.current,
            walkShownAt: () => listener?.walkShownAt,
            now: DateTime.now,
          ).step,
      ],
      presenceJobs: [
        PresenceJob(channel: mac, api: dashboardApi, now: DateTime.now, listening: () => listener?.listening ?? false, log: hearthLog),
      ],
      jobs: [HelperMoveOver(const ProcessShell(), macHelperFiles(), mac), ...resign],
      networkUp: networkUp,
      log: hearthLog,
    ).start());
    if (listener != null) {
      // A stream that slept with the Mac, or lost its network, is likely dead without knowing it: connect again.
      mac.events.where((e) => e.kind == 'wake').listen((_) => unawaited(listener.reconnect()));
      networkUp.listen((_) => unawaited(listener.reconnect()));
      unawaited(listener.start().catchError((Object e) => hearthLog('reminders: start failed (${e.runtimeType})')));
      // macOS asks once whether Hearth may show notifications; better at launch than at the first reminder.
      unawaited(mac.notifyAuth().then((a) => hearthLog('notifications: $a')).catchError((Object e) => hearthLog('notifications: ${e.runtimeType}')));
    }
  }
  // Already set up: make sure the hourly job is registered (keeps an existing one).
  // Never in the way of the window: a keychain that won't answer only delays the job to the next start.
  try {
    if (await configs.load() != null) await scheduleBackgroundSync();
  } catch (e) {
    debugPrint('Hearth: background sync not scheduled: $e');
  }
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
