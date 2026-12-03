import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:workmanager/workmanager.dart';

import '../app/services.dart';
import '../collectors/health/health_channel.dart';
import '../collectors/screen_time/usage_channel.dart';
import '../core/api.dart';
import '../core/config.dart';
import '../core/db.dart';
import '../habits/habits_repo.dart';
import '../widgets/widget_actions.dart';
import '../widgets/widget_inbox.dart';
import 'quick_sync.dart';

const _task = 'sync';
const _unique = 'pd-hourly-sync';

/// Android only: screen time and health every 15 minutes (WorkManager's floor; the Xiaomi may stretch it).
const _quickTask = 'quick';
const _quickUnique = 'pd-quick-sync';

/// iOS runs the job as a BGAppRefreshTask: the id must be listed in Info.plist (`BGTaskSchedulerPermittedIdentifiers`)
/// and registered in AppDelegate. iOS decides when it runs (earliest every hour).
const iosRefreshTask = 'app.hearth.dashboard.sync';

/// The background jobs (WorkManager, their own Flutter engine): the hourly sync, and on Android the 15-minute quick
/// run. Never throws: a failed run is in the report. Neither pings presence (spec §7.6 narrowed by build 2: a
/// background ping would count as use).
@pragma('vm:entry-point')
void callbackDispatcher() {
  Workmanager().executeTask((task, input) async {
    WidgetsFlutterBinding.ensureInitialized();
    final config = await ConfigStore().load();
    if (config == null) return true;
    final db = AppDb.open();
    final api = Api(config);
    if (task == _quickTask) {
      try {
        final version = (await PackageInfo.fromPlatform()).version;
        await runQuickSync(api, config,
            collectors: quickCollectors(DbKv(db),
                usage: const UsageChannel(), health: const HealthChannel(), appVersion: version, osBuild: Platform.operatingSystemVersion));
      } catch (_) {
        // The next quarter-hour runs anyway.
      } finally {
        api.close();
        await db.close();
      }
      return true;
    }
    try {
      final habits = HabitsRepo(db: db, kv: DbKv(db), api: () async => api, now: DateTime.now);
      // The iPhone widgets' taps made since the app last ran go out with this sync.
      final group = await appGroupDir();
      if (group != null) await WidgetInbox(group).drain(habits, const HomeWidgetSink());
      await (await buildRunner(db, background: true, habits: habits)).runAll(api, config);
      // The widgets follow the hourly refresh too.
      await publishWidgets(habits, const HomeWidgetSink());
    } catch (_) {
      // Reported by the runner where it can be; nothing to retry here, the next hour runs anyway.
    } finally {
      api.close();
      await db.close();
    }
    return true;
  });
}

/// Every hour while the phone has a network; Android may stretch it to save battery, and iOS decides itself.
Future<void> scheduleBackgroundSync() async {
  if (Platform.isIOS) {
    await Workmanager().initialize(callbackDispatcher);
    await Workmanager().registerPeriodicTask(iosRefreshTask, iosRefreshTask, frequency: const Duration(hours: 1), initialDelay: const Duration(hours: 1));
    return;
  }
  if (!Platform.isAndroid) return;
  await Workmanager().initialize(callbackDispatcher);
  await Workmanager().registerPeriodicTask(
    _unique,
    _task,
    frequency: const Duration(hours: 1),
    constraints: Constraints(networkType: NetworkType.connected),
    existingWorkPolicy: ExistingPeriodicWorkPolicy.keep,
  );
  await Workmanager().registerPeriodicTask(
    _quickUnique,
    _quickTask,
    frequency: const Duration(minutes: 15),
    constraints: Constraints(networkType: NetworkType.connected),
    existingWorkPolicy: ExistingPeriodicWorkPolicy.keep,
  );
}

Future<void> cancelBackgroundSync() async {
  if (Platform.isIOS) return Workmanager().cancelByUniqueName(iosRefreshTask);
  if (!Platform.isAndroid) return;
  await Workmanager().cancelByUniqueName(_unique);
  await Workmanager().cancelByUniqueName(_quickUnique);
}
