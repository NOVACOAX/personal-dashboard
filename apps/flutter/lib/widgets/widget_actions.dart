import 'dart:async';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:home_widget/home_widget.dart';
import 'package:path_provider_foundation/path_provider_foundation.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/db.dart';
import '../habits/habits_repo.dart';
import '../habits/overlay.dart';
import 'widget_data.dart';

/// Where widget data goes: the Android and iPhone widgets (`HomeWidgetSink`), or a fake in tests.
abstract class WidgetSink {
  Future<void> write(Map<String, Object> data);
  Future<void> update();
}

/// The Kotlin providers in `android/app/src/main/kotlin/app/hearth/dashboard/widgets/`.
const widgetProviders = ['app.hearth.dashboard.widgets.WaterWidget', 'app.hearth.dashboard.widgets.PlantsWidget', 'app.hearth.dashboard.widgets.TimerWidget'];

/// The iPhone widgets' kinds (`ios/HearthWidgets/`), home screen and lock screen, and the App Group they read.
const iosWidgetKinds = ['WaterWidget', 'PlantsWidget', 'TimerWidget', 'LockWaterWidget', 'LockPlantsWidget', 'LockTimerWidget', 'LockReadingWidget'];
const appGroupId = 'group.app.hearth.dashboard';

/// The Mac's App Group: team-prefixed, since the Mac app has no provisioning profile (docs/handoff-mac-test.md).
const macAppGroupId = 'TEAMID0000.app.hearth.dashboard';

/// The App Group container the iPhone widgets share with the app (null elsewhere; the Mac asks its own channel,
/// `MacChannel.appGroupDir`, since path_provider only knows App Groups on iOS).
Future<Directory?> appGroupDir() async {
  if (!Platform.isIOS) return null;
  final path = await PathProviderFoundation().getContainerPath(appGroupIdentifier: appGroupId);
  return path == null ? null : Directory(path);
}

class HomeWidgetSink implements WidgetSink {
  const HomeWidgetSink();
  @override
  Future<void> write(Map<String, Object> data) async {
    if (!Platform.isAndroid && !Platform.isIOS) return;
    if (Platform.isIOS && HomeWidget.groupId == null) await HomeWidget.setAppGroupId(appGroupId);
    for (final e in data.entries) {
      // The iPhone widget runs in its own sandbox: the cover is copied into the App Group for it.
      if (Platform.isIOS && e.key == 'timer.cover' && e.value is String && (e.value as String).isNotEmpty) {
        final f = File(e.value as String);
        if (f.existsSync()) {
          await HomeWidget.saveFile('timer.cover', f.readAsBytesSync(), extension: 'img');
          continue;
        }
      }
      await HomeWidget.saveWidgetData<Object>(e.key, e.value);
    }
  }

  @override
  Future<void> update() async {
    if (Platform.isIOS) {
      for (final k in iosWidgetKinds) {
        await HomeWidget.updateWidget(iOSName: k);
      }
      return;
    }
    if (!Platform.isAndroid) return;
    for (final p in widgetProviders) {
      await HomeWidget.updateWidget(qualifiedAndroidName: p);
    }
  }
}

/// Writes the app's current view to the widgets and redraws them.
Future<void> publishWidgets(HabitsRepo repo, WidgetSink sink) async {
  final last = await repo.lastBook();
  final v = await repo.current();
  final cover = await repo.covers.file(v?.timer?.cover ?? (v?.timer == null ? last?.cover : null));
  await sink.write(widgetData(v, repo.now(), lastBook: last == null ? null : (last.id, last.title), coverFile: cover?.path));
  await sink.update();
}

/// A widget button: the same tap as in the app (a client id, through the outbox), the widget redrawn at once with
/// the tap on top, then one try to send it and refresh, for at most [wait]. Offline it waits in the outbox for the
/// app or the hourly job.
///
/// A tap queued by the iPhone widget brings its own [clientId] and the time it was made ([at]).
Future<void> handleWidgetAction(Uri? uri, HabitsRepo repo, WidgetSink sink, {Duration wait = const Duration(seconds: 8), String? clientId, DateTime? at}) async {
  final action = '${uri?.host ?? ''}${uri?.path ?? ''}';
  final timer = (await repo.current())?.timer;
  switch (action) {
    case 'water/add':
      await repo.addGlass(clientId: clientId, at: at);
    case 'plants/waterAll':
      await repo.waterPlants(const [], clientId, at);
    case 'timer/start':
      final last = await repo.lastBook();
      if (timer != null || last == null) return;
      // No start page: the dashboard starts from where the book was left.
      await repo.startTimer(last.id, last.title, clientId: clientId, at: at);
    case 'timer/pause':
      if (timer == null || timer.pausedAt != null) return;
      await repo.pauseTimer(clientId: clientId, at: at);
    case 'timer/resume':
      // After a long pause the page is needed first: the app asks for it.
      if (timer == null || timer.pausedAt == null || (at ?? repo.now()).toUtc().difference(timer.pausedAt!) > pauseEndsSession) return;
      await repo.resumeTimer(clientId: clientId, at: at);
    default:
      return;
  }
  await publishWidgets(repo, sink);
  final sending = repo.syncing;
  if (sending != null) await sending.timeout(wait, onTimeout: () {}).catchError((_) {});
  await publishWidgets(repo, sink);
}

/// Runs widget taps one after another on one repo. Taps can come in while an earlier one is still sending; each
/// is kept (a tap is never lost because another one closed the database under it).
class WidgetRunner {
  WidgetRunner(this._repo, this._sink);
  final Future<HabitsRepo> Function() _repo;
  final WidgetSink _sink;
  Future<void> _last = Future.value();
  HabitsRepo? _made;

  Future<void> run(Uri? uri) {
    final next = _last.catchError((_) {}).then((_) async => handleWidgetAction(uri, _made ??= await _repo(), _sink));
    _last = next;
    return next;
  }
}

/// One runner for the background engine: the database stays open for the engine's life.
final _background = WidgetRunner(() async {
  final db = AppDb.open();
  final configs = ConfigStore();
  return HabitsRepo(
    db: db,
    kv: DbKv(db),
    api: () async {
      final c = await configs.load();
      return c == null ? null : Api(c);
    },
    now: DateTime.now,
  );
}, const HomeWidgetSink());

/// The widgets' buttons run this in a background Flutter engine, with the app possibly killed.
@pragma('vm:entry-point')
Future<void> widgetBackgroundCallback(Uri? uri) async {
  WidgetsFlutterBinding.ensureInitialized();
  await _background.run(uri);
}
