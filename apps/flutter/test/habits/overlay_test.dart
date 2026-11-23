import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/habits/models.dart';
import 'package:personal_dashboard/habits/overlay.dart';

import 'fixtures.dart';

void main() {
  test('the cached answer round-trips through JSON', () {
    final v = today();
    expect(HabitsToday.fromJson(v.toJson()).toJson(), v.toJson());
    expect(cardOf(v, 'Water').status, DayStatus.open);
    expect(cardOf(v, 'Stretch').schedule, {'type': 'weekdays', 'days': [1, 3, 5]});
  });

  test('a queued glass shows on top of the cached count', () {
    final v = applyPending(today(water: 1000), [glassItem('g1')], now);
    final w = cardOf(v, 'Water');
    expect(w.value, 1250);
    expect(w.progressText, '5 of 8 glasses');
    expect(w.todayLogIds.last, 'g1');
    expect(w.pending, isTrue);
    expect(cardOf(v, 'Steps').pending, isFalse);
  });

  test('a glass the cache already counts is not added twice', () {
    final v = applyPending(today(water: 1000), [glassItem('s4')], now);
    expect(cardOf(v, 'Water').value, 1000);
  });

  test('a queued undo takes its glass off', () {
    final v = applyPending(today(water: 1000), [item('u1', '/api/habits/logs/undo', {'target': 's4'})], now);
    final w = cardOf(v, 'Water');
    expect(w.value, 750);
    expect(w.todayLogIds, ['s1', 's2', 's3']);
    expect(w.progressText, '3 of 8 glasses');
  });

  test('queued taps from yesterday are not shown on today', () {
    final v = applyPending(today(water: 1000), [glassItem('g1', at: DateTime(2026, 11, 22, 23, 50))], now);
    expect(cardOf(v, 'Water').value, 1000);
  });

  test('water becomes met when queued glasses reach the goal; the streak stays cached', () {
    final v = applyPending(today(water: 1750), [glassItem('g1')], now);
    final w = cardOf(v, 'Water');
    expect(w.status, DayStatus.met);
    expect(w.streak.current, 12);
    expect(w.week.first, DayStatus.met);
  });

  test('an own habit ticked offline shows done, untick takes it back', () {
    final ticked = applyPending(today(), [item('t9', '/api/habits/logs', {'habitId': 6})], now);
    expect(cardOf(ticked, 'Stretch'), isA<HabitCard>().having((c) => c.status, 'status', DayStatus.met).having((c) => c.progressText, 'text', 'Done'));
    final back = applyPending(today(stretchDone: true), [item('u1', '/api/habits/logs/undo', {'target': 't1'})], now);
    expect(cardOf(back, 'Stretch').status, DayStatus.open);
    expect(cardOf(back, 'Stretch').progressText, 'Mon, Wed, Fri');
  });

  test('"Water all" waters the plants that are due', () {
    final v = applyPending(today(), [item('w1', '/api/habits/logs', {'habitKey': 'plants'})], now);
    expect(v.plants.map((p) => (p.name, p.dueInDays, p.lastWatered)), [('Basil', 2, '2026-11-23'), ('Fern', 3, '2026-11-23'), ('Monstera', 3, '2026-11-19')]);
    expect(cardOf(v, 'Plants').progressText, 'All watered');
    expect(cardOf(v, 'Plants').status, DayStatus.met);
  });

  test('one plant watered leaves the others due', () {
    final v = applyPending(today(), [item('w1', '/api/habits/logs', {'habitKey': 'plants', 'plantIds': [11]})], now);
    expect(cardOf(v, 'Plants').progressText, '1 plant due');
  });

  test('a goal change shows at once', () {
    final v = applyPending(today(water: 1000), [item('g', '/api/habits/1/goal', {'target': 2500, 'glassMl': 250}, method: 'PUT')], now);
    expect(cardOf(v, 'Water').goal.target, 2500);
    expect(cardOf(v, 'Water').progressText, '4 of 10 glasses');
  });

  test('a new own habit shows at once, waiting to send', () {
    final v = applyPending(today(), [item('h1', '/api/habits', {'name': 'Read aloud', 'icon': 'record_voice_over', 'schedule': {'type': 'weekdays', 'days': [1, 3, 5]}})], now);
    final c = cardOf(v, 'Read aloud');
    expect(c.pending, isTrue);
    expect(c.id, lessThan(0));
    expect(c.progressText, 'Mon, Wed, Fri');
    expect(c.status, DayStatus.open);
  });

  test('a deleted habit and a renamed one', () {
    final v = applyPending(today(), [
      item('d', '/api/habits/6', {}, method: 'DELETE'),
      item('r', '/api/habits/5', {'name': 'Doomscroll'}, method: 'PATCH'),
    ], now);
    expect(v.habits.any((h) => h.name == 'Stretch'), isFalse);
    expect(cardOf(v, 'Doomscroll').key, 'doom');
  });

  test('plants added, edited and removed offline', () {
    final v = applyPending(today(), [
      item('p', '/api/plants', {'name': 'Mint', 'everyDays': 3}),
      item('e', '/api/plants/13', {'everyDays': 5}, method: 'PATCH'),
      item('x', '/api/plants/11', {}, method: 'DELETE'),
    ], now);
    expect(v.plants.map((p) => (p.name, p.dueInDays)), [('Fern', 0), ('Monstera', 1), ('Mint', 0)]);
    expect(cardOf(v, 'Plants').progressText, '2 plants due');
  });

  test('a day old cache starts the day over', () {
    final v = applyPending(today(water: 2000, stretchDone: true, date: '2026-11-22'), const [], now);
    expect(v.date, '2026-11-23');
    expect(cardOf(v, 'Water').value, 0);
    expect(cardOf(v, 'Water').progressText, '0 of 8 glasses');
    expect(cardOf(v, 'Water').todayLogIds, isEmpty);
    expect(cardOf(v, 'Stretch').status, DayStatus.open);
    expect(v.plants.first.dueInDays, -3);
  });
}
