import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:workmanager/workmanager.dart';

import '../app/services.dart';
import '../core/api.dart';
import '../core/config.dart';
import '../core/db.dart';
import '../habits/habits_repo.dart';
import '../widgets/widget_actions.dart';
import '../widgets/widget_inbox.dart';

const _task = 'sync';
const _unique = 'pd-hourly-sync';

/// iOS runs the job as a BGAppRefreshTask: the id must be listed in Info.plist (`BGTaskSchedulerPermittedIdentifiers`)
/// and registered in AppDelegate. iOS decides when it runs (earliest every hour).
const iosRefreshTask = 'app.hearth.dashboard.sync';

/// The hourly background job (WorkManager, its own Flutter engine). Never throws: a failed run is in the report.
@pragma('vm:entry-point')
void callbackDispatcher() {
  Workmanager().executeTask((task, input) async {
    WidgetsFlutterBinding.ensureInitialized();
    final config = await ConfigStore().load();
    if (config == null) return true;
    final db = AppDb.open();
    final api = Api(config);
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
}

Future<void> cancelBackgroundSync() async {
  if (Platform.isIOS) return Workmanager().cancelByUniqueName(iosRefreshTask);
  if (!Platform.isAndroid) return;
  await Workmanager().cancelByUniqueName(_unique);
}
