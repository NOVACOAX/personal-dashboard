import 'dart:async';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:home_widget/home_widget.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/db.dart';
import '../habits/habits_repo.dart';
import '../habits/overlay.dart';
import 'widget_data.dart';

/// Where widget data goes: the Android widgets (`HomeWidgetSink`), or a fake in tests.
abstract class WidgetSink {
  Future<void> write(Map<String, Object> data);
  Future<void> update();
}

/// The Kotlin providers in `android/app/src/main/kotlin/app/hearth/dashboard/widgets/`.
const widgetProviders = ['app.hearth.dashboard.widgets.WaterWidget', 'app.hearth.dashboard.widgets.PlantsWidget', 'app.hearth.dashboard.widgets.TimerWidget'];

class HomeWidgetSink implements WidgetSink {
  const HomeWidgetSink();
  @override
  Future<void> write(Map<String, Object> data) async {
    if (!Platform.isAndroid) return;
    for (final e in data.entries) {
      await HomeWidget.saveWidgetData<Object>(e.key, e.value);
    }
  }

  @override
  Future<void> update() async {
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
Future<void> handleWidgetAction(Uri? uri, HabitsRepo repo, WidgetSink sink, {Duration wait = const Duration(seconds: 8)}) async {
  final action = '${uri?.host ?? ''}${uri?.path ?? ''}';
  final timer = (await repo.current())?.timer;
  switch (action) {
    case 'water/add':
      await repo.addGlass();
    case 'plants/waterAll':
      await repo.waterPlants();
    case 'timer/start':
      final last = await repo.lastBook();
      if (timer != null || last == null) return;
      // No start page: the dashboard starts from where the book was left.
      await repo.startTimer(last.id, last.title);
    case 'timer/pause':
      if (timer == null || timer.pausedAt != null) return;
      await repo.pauseTimer();
    case 'timer/resume':
      // After a long pause the page is needed first: the app asks for it.
      if (timer == null || timer.pausedAt == null || repo.now().toUtc().difference(timer.pausedAt!) > pauseEndsSession) return;
      await repo.resumeTimer();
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
