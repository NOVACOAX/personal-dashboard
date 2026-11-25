import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/mac/day_extras.dart';
import 'package:personal_dashboard/widgets/widget_data.dart';

import '../habits/fixtures.dart';

Map<String, dynamic> fixture(String name) => jsonDecode(File('test/fixtures/$name').readAsStringSync()) as Map<String, dynamic>;

void main() {
  final x = DayExtras.fromJson(fixture('today.json'), fixture('timeline_day.json'), DateTime(2026, 11, 25, 14, 5));

  test('the Mac widgets get every phone key unchanged, plus their own', () {
    final phone = widgetData(today(), now);
    final mac = macWidgetData(today(), x, now);
    for (final e in phone.entries) {
      expect(mac[e.key], e.value, reason: e.key);
    }
    final habits = (jsonDecode(mac['today.habits']! as String) as List).cast<Map<String, dynamic>>();
    expect(habits.map((h) => h['name']), today().habits.map((h) => h.name));
    expect(habits.first.keys, containsAll(['name', 'icon', 'progressText', 'value', 'goal', 'status', 'streak', 'week']));
    expect(mac['screen.totalMin'], 232);
    expect(mac['screen.doomMin'], 42);
    expect(mac['screen.limitMin'], 60);
    final top = (jsonDecode(mac['screen.top']! as String) as List).cast<Map<String, dynamic>>();
    expect(top, hasLength(3));
    expect(top.first, {'name': 'Visual Studio Code', 'minutes': 81, 'doom': false});
    expect(mac['steps.today'], 6744);
    expect((jsonDecode(mac['steps.byHour']! as String) as List), hasLength(24));
    final strip = (jsonDecode(mac['strip']! as String) as List).cast<Map<String, dynamic>>();
    expect(strip.first.keys, containsAll(['lane', 'startMin', 'endMin']));
    expect(mac['extras.updatedAt'], DateTime(2026, 11, 25, 14, 5).toUtc().toIso8601String());
  });

  test('with no extras yet the extras keys are absent, not zero', () {
    final mac = macWidgetData(today(), null, now);
    for (final k in ['screen.totalMin', 'screen.doomMin', 'screen.limitMin', 'screen.top', 'steps.today', 'steps.byHour', 'strip', 'extras.updatedAt']) {
      expect(mac.containsKey(k), isFalse, reason: k);
    }
    expect(mac.containsKey('today.habits'), isTrue);
  });
}
