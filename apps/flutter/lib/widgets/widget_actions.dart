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
  await sink.write(widgetData(await repo.current(), repo.now(), lastBook: last == null ? null : (last.id, last.title)));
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

/// The widgets' buttons run this in a background Flutter engine, with the app possibly killed.
@pragma('vm:entry-point')
Future<void> widgetBackgroundCallback(Uri? uri) async {
  WidgetsFlutterBinding.ensureInitialized();
  final db = AppDb.open();
  final configs = ConfigStore();
  Api? api;
  try {
    final repo = HabitsRepo(
      db: db,
      kv: DbKv(db),
      api: () async {
        final c = await configs.load();
        return api = c == null ? null : Api(c);
      },
      now: DateTime.now,
    );
    await handleWidgetAction(uri, repo, const HomeWidgetSink());
  } finally {
    api?.close();
    await db.close();
  }
}
