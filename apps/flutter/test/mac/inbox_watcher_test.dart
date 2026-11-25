import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/mac/inbox_watcher.dart';

void main() {
  late Directory group;
  setUp(() => group = Directory.systemTemp.createTempSync('hearth-group'));
  tearDown(() => group.deleteSync(recursive: true));

  Future<void> tap(String id) => File('${group.path}/pending-taps/$id.json').writeAsString('{"id":"$id","url":"homewidget://water/add","at":1}');

  test('a tap queued while Hearth was not running drains at start', () async {
    Directory('${group.path}/pending-taps').createSync();
    await tap('a');
    var drains = 0;
    final w = InboxWatcher(group, () async => drains++);
    await w.start();
    expect(drains, 1);
    await w.stop();
  });

  test('a tap written after start drains once within a second', () async {
    var drains = 0;
    final w = InboxWatcher(group, () async => drains++);
    await w.start();
    final before = drains;
    await tap('b');
    await Future<void>.delayed(const Duration(milliseconds: 1000));
    expect(drains - before, 1);
    await w.stop();
  });

  test('three taps written together drain in one call', () async {
    var drains = 0;
    final w = InboxWatcher(group, () async => drains++);
    await w.start();
    final before = drains;
    await Future.wait([tap('c1'), tap('c2'), tap('c3')]);
    await Future<void>.delayed(const Duration(milliseconds: 1000));
    expect(drains - before, 1);
    await w.stop();
  });
}
