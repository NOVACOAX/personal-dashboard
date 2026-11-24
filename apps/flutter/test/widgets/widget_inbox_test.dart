import 'dart:convert';
import 'dart:io';

import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/core/db.dart';
import 'package:personal_dashboard/habits/habits_repo.dart';
import 'package:personal_dashboard/widgets/widget_actions.dart';
import 'package:personal_dashboard/widgets/widget_inbox.dart';

import '../habits/fake_dashboard.dart';
import '../habits/fixtures.dart';
import 'widget_actions_test.dart' show FakeSink;

/// What the iPhone widget's App Intent writes for one tap (`HearthWidgets/Shared.swift`, `TapInbox.add`).
void widgetTap(Directory group, String id, String url, DateTime at) {
  final dir = Directory('${group.path}/${WidgetInbox.tapsDir}')..createSync(recursive: true);
  File('${dir.path}/$id.json').writeAsStringSync(jsonEncode({'id': id, 'url': url, 'at': at.millisecondsSinceEpoch}));
}

void main() {
  late AppDb db;
  late FakeDashboard dash;
  late HabitsRepo repo;
  late FakeSink sink;
  late Directory group;

  setUp(() async {
    db = AppDb(NativeDatabase.memory());
    dash = FakeDashboard();
    repo = HabitsRepo(db: db, kv: DbKv(db), api: () async => dash.api(), now: () => now);
    sink = FakeSink();
    group = Directory.systemTemp.createTempSync('group');
    await repo.refresh();
  });
  tearDown(() async {
    await db.close();
    group.deleteSync(recursive: true);
  });

  test('an iPhone widget tap becomes the same outbox item as the Android one, with the widget\'s id and time', () async {
    dash.online = false;
    final tappedAt = now.subtract(const Duration(minutes: 20));
    widgetTap(group, 'A1B2C3D4-0000-4000-8000-000000000001', 'homewidget://water/add', tappedAt);
    await WidgetInbox(group).drain(repo, sink);
    final ios = (await repo.outbox.pendingItems()).single;

    // The same tap through the Android path.
    final db2 = AppDb(NativeDatabase.memory());
    final repo2 = HabitsRepo(db: db2, kv: DbKv(db2), api: () async => dash.api(), now: () => tappedAt);
    await repo2.refresh();
    await handleWidgetAction(Uri.parse('homewidget://water/add'), repo2, FakeSink());
    final android = (await repo2.outbox.pendingItems()).single;
    await db2.close();

    expect(ios.clientId, 'A1B2C3D4-0000-4000-8000-000000000001');
    expect(ios.path, android.path);
    expect({...ios.body}..remove('clientId'), {...android.body}..remove('clientId'));
    expect(ios.body['at'], tappedAt.toUtc().toIso8601String());
  });

  test('the queued taps are moved into the outbox once, then the queue is empty', () async {
    dash.online = false;
    for (var i = 1; i <= 3; i++) {
      widgetTap(group, 'tap-$i', 'homewidget://water/add', now.subtract(Duration(minutes: 10 - i)));
    }
    await WidgetInbox(group).drain(repo, sink);
    expect(await repo.outbox.pending(), 3);
    expect(Directory('${group.path}/${WidgetInbox.tapsDir}').listSync(), isEmpty);
    await WidgetInbox(group).drain(repo, sink);
    expect(await repo.outbox.pending(), 3);
    expect(sink.writes.last['water.glasses'], 3);
    dash.online = true;
    await repo.sync();
    expect(dash.glasses, ['tap-1', 'tap-2', 'tap-3']);
  });

  test('a tap left in the queue after a crash is not added twice', () async {
    dash.online = false;
    widgetTap(group, 'tap-1', 'homewidget://water/add', now);
    await WidgetInbox(group).drain(repo, sink);
    // The file came back (the app died before deleting it): the same id is already in the outbox.
    widgetTap(group, 'tap-1', 'homewidget://water/add', now);
    await WidgetInbox(group).drain(repo, sink);
    expect(await repo.outbox.pending(), 1);
  });

  test('taps are replayed in the order they were made', () async {
    await repo.rememberLastBook(2, 'The Overstory', 212);
    dash.online = false;
    widgetTap(group, 'b-pause', 'homewidget://timer/pause', now.subtract(const Duration(minutes: 1)));
    widgetTap(group, 'a-start', 'homewidget://timer/start', now.subtract(const Duration(minutes: 5)));
    await WidgetInbox(group).drain(repo, sink);
    expect((await repo.outbox.pendingItems()).map((i) => i.path), ['/api/reading/timer', '/api/reading/timer/pause']);
    expect(sink.writes.last['timer.state'], 'paused');
  });

  test('a broken file is dropped, not retried forever', () async {
    final dir = Directory('${group.path}/${WidgetInbox.tapsDir}')..createSync(recursive: true);
    File('${dir.path}/junk.json').writeAsStringSync('{not json');
    await WidgetInbox(group).drain(repo, sink);
    expect(dir.listSync(), isEmpty);
    expect(await repo.outbox.pending(), 0);
  });

  test('no queue folder yet is fine', () async {
    await WidgetInbox(group).drain(repo, sink);
    expect(await repo.outbox.pending(), 0);
  });
}
