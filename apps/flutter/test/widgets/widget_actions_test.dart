import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/core/db.dart';
import 'package:personal_dashboard/habits/habits_repo.dart';
import 'package:personal_dashboard/widgets/widget_actions.dart';

import '../habits/fake_dashboard.dart';
import '../habits/fixtures.dart';

class FakeSink implements WidgetSink {
  final writes = <Map<String, Object>>[];
  var updates = 0;
  @override
  Future<void> write(Map<String, Object> data) async => writes.add(data);
  @override
  Future<void> update() async => updates++;
}

void main() {
  late AppDb db;
  late FakeDashboard dash;
  late HabitsRepo repo;
  late FakeSink sink;

  setUp(() async {
    db = AppDb(NativeDatabase.memory());
    dash = FakeDashboard();
    repo = HabitsRepo(db: db, kv: DbKv(db), api: () async => dash.api(), now: () => now);
    sink = FakeSink();
    await repo.refresh();
  });
  tearDown(() => db.close());

  test('a widget +1 with no network queues one glass, shows it at once, and a later drain sends it once', () async {
    dash.online = false;
    await handleWidgetAction(Uri.parse('homewidget://water/add'), repo, sink);
    expect(await repo.outbox.pending(), 1);
    expect(sink.writes.first['water.glasses'], 1);
    expect(sink.writes.first['water.pending'], isTrue);
    expect(sink.updates, greaterThan(0));
    dash.online = true;
    await repo.sync();
    await repo.sync();
    expect(dash.glasses, hasLength(1));
    expect(await repo.outbox.pending(), 0);
  });

  test('two widget taps are two glasses, not a replay', () async {
    dash.online = false;
    await handleWidgetAction(Uri.parse('homewidget://water/add'), repo, sink);
    await handleWidgetAction(Uri.parse('homewidget://water/add'), repo, sink);
    expect(sink.writes.last['water.glasses'], 2);
    dash.online = true;
    await repo.sync();
    expect(dash.glasses, hasLength(2));
  });

  test('online, the tap is sent before the callback ends and the widget shows the dashboard\'s answer', () async {
    await handleWidgetAction(Uri.parse('homewidget://water/add'), repo, sink);
    expect(dash.glasses, hasLength(1));
    expect(sink.writes.last['water.glasses'], 1);
    expect(sink.writes.last['water.pending'], isFalse);
  });

  test('water all from the widget', () async {
    await handleWidgetAction(Uri.parse('homewidget://plants/waterAll'), repo, sink);
    expect(sink.writes.last['plants.due'], 0);
  });

  test('timer start on the widget restarts the last book; pause and resume follow', () async {
    await repo.rememberLastBook(2, 'The Overstory', 212);
    dash.online = false;
    await handleWidgetAction(Uri.parse('homewidget://timer/start'), repo, sink);
    expect(sink.writes.last['timer.state'], 'running');
    expect(sink.writes.last['timer.book'], 'The Overstory');
    await handleWidgetAction(Uri.parse('homewidget://timer/pause'), repo, sink);
    expect(sink.writes.last['timer.state'], 'paused');
  });

  test('an unknown action changes nothing', () async {
    await handleWidgetAction(Uri.parse('homewidget://nothing'), repo, sink);
    expect(await repo.outbox.pending(), 0);
  });

  test('taps that come in while another is still running are all kept', () async {
    dash.online = false;
    final runner = WidgetRunner(() async => repo, sink);
    await Future.wait([for (var i = 0; i < 3; i++) runner.run(Uri.parse('homewidget://water/add'))]);
    expect(await repo.outbox.pending(), 3);
    expect(sink.writes.last['water.glasses'], 3);
  });
}
