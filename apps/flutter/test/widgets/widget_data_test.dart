import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/habits/overlay.dart';
import 'package:personal_dashboard/widgets/widget_data.dart';

import '../habits/fixtures.dart';

void main() {
  test('a cached view plus a queued glass gives the water widget 6 glasses, waiting', () {
    final v = applyPending(today(water: 1250), [glassItem('g1')], now);
    final d = widgetData(v, now);
    expect(d['water.glasses'], 6);
    expect(d['water.goalGlasses'], 8);
    expect(d['water.pending'], isTrue);
  });

  test('plants say how many are due and which', () {
    final d = widgetData(today(), now);
    expect(d['plants.due'], 2);
    expect(d['plants.next'], 'Basil, Fern');
    final watered = widgetData(applyPending(today(), [item('w', '/api/habits/logs', {'habitKey': 'plants'})], now), now);
    expect(watered['plants.due'], 0);
    expect(watered['plants.next'], 'All watered');
  });

  test('the timer: idle with the last book, running with its start, paused with its time, waiting for the page', () {
    expect(widgetData(today(), now, lastBook: (2, 'The Overstory')), containsPair('timer.state', 'idle'));
    expect(widgetData(today(), now, lastBook: (2, 'The Overstory'))['timer.book'], 'The Overstory');
    expect(widgetData(today(), now)['timer.book'], '');
    final t0 = DateTime.utc(2026, 11, 23, 7);
    final running = widgetData(today(timer: {'bookId': 2, 'title': 'The Overstory', 'startedAt': t0.toIso8601String(), 'startPage': 1, 'pausedAt': null, 'needsPage': false}), now);
    expect(running['timer.state'], 'running');
    expect(running['timer.startedAtMs'], '${t0.millisecondsSinceEpoch}');
    final paused = widgetData(today(timer: {'bookId': 2, 'title': 'B', 'startedAt': t0.toIso8601String(), 'startPage': 1, 'pausedAt': t0.add(const Duration(minutes: 42)).toIso8601String(), 'needsPage': false}), now);
    expect(paused['timer.state'], 'paused');
    expect(paused['timer.elapsedMs'], '${const Duration(minutes: 42).inMilliseconds}');
    final page = widgetData(today(timer: {'bookId': 2, 'title': 'B', 'startedAt': t0.toIso8601String(), 'startPage': 1, 'pausedAt': t0.toIso8601String(), 'needsPage': true}), now);
    expect(page['timer.state'], 'needsPage');
  });

  test('nothing cached yet still gives every key', () {
    final d = widgetData(null, now);
    expect(d.keys, containsAll(['water.glasses', 'water.goalGlasses', 'water.pending', 'plants.due', 'plants.next', 'timer.state', 'timer.book', 'updatedAt']));
    expect(d['water.glasses'], 0);
  });

  test('the timer widget gets the cover as a file on the phone', () {
    expect(widgetData(today(), now, lastBook: (2, 'The Overstory'), coverFile: '/data/covers/x')['timer.cover'], '/data/covers/x');
    expect(widgetData(today(), now)['timer.cover'], '');
  });

  test('the lock-screen reading line: minutes today against the goal', () {
    final d = widgetData(today(), now);
    expect(d['reading.minutes'], 12);
    expect(d['reading.goalMinutes'], 20);
    expect(widgetData(null, now)['reading.minutes'], 0);
  });
}
