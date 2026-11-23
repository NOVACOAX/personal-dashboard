import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/collectors/screen_time/sessionize.dart';
import 'package:personal_dashboard/collectors/screen_time/usage_channel.dart';

final day = DateTime.utc(2026, 11, 22, 6); // 09:00 Nairobi
DateTime t(int min, [int sec = 0]) => day.add(Duration(minutes: min, seconds: sec));
UsageEvent ev(String pkg, int type, DateTime ts) => UsageEvent(pkg: pkg, type: type, ts: ts);
const resumed = UsageEvent.activityResumed, paused = UsageEvent.activityPaused;
const screenOff = UsageEvent.screenNonInteractive, shutdown = UsageEvent.deviceShutdown;
String fmt(List<AppSession> s) => s.map((x) => '${x.pkg} ${x.start.difference(day).inSeconds}-${x.end.difference(day).inSeconds}').join(', ');

void main() {
  final end = t(600);

  test('resume → pause makes one session', () {
    expect(fmt(sessionize([ev('a', resumed, t(0)), ev('a', paused, t(10))], windowEnd: end)), 'a 0-600');
  });

  test('switching apps closes the previous one', () {
    expect(fmt(sessionize([ev('a', resumed, t(0)), ev('b', resumed, t(5)), ev('b', paused, t(8))], windowEnd: end)), 'a 0-300, b 300-480');
  });

  test('screen off closes the open session', () {
    expect(fmt(sessionize([ev('a', resumed, t(0)), ev('android', screenOff, t(5)), ev('a', paused, t(7))], windowEnd: end)), 'a 0-300');
  });

  test('shutting down closes the open session', () {
    expect(fmt(sessionize([ev('a', resumed, t(0)), ev('android', shutdown, t(3))], windowEnd: end)), 'a 0-180');
  });

  test('an app still open at the window end is closed there', () {
    final s = sessionize([ev('a', resumed, t(0))], windowEnd: t(20));
    expect(fmt(s), 'a 0-1200');
    expect(s.single.end, t(20));
  });

  test('sessions over 24 h and under 1 s are dropped', () {
    expect(sessionize([ev('a', resumed, t(0)), ev('a', paused, t(0, 0).add(const Duration(milliseconds: 500)))], windowEnd: end), isEmpty);
    expect(sessionize([ev('a', resumed, t(0)), ev('a', paused, t(24 * 60 + 1))], windowEnd: t(3000)), isEmpty);
  });

  test('the launcher is ignored', () {
    expect(fmt(sessionize([ev('home', resumed, t(0)), ev('a', resumed, t(1)), ev('a', paused, t(2)), ev('home', resumed, t(2))], windowEnd: t(5), ignore: {'home'})), 'a 60-120');
  });

  test('a pause from another app does not close the open one', () {
    expect(fmt(sessionize([ev('a', resumed, t(0)), ev('b', paused, t(1)), ev('a', paused, t(2))], windowEnd: end)), 'a 0-120');
  });

  test('moving between screens of one app is one session', () {
    // Activity A pauses, activity B of the same app resumes a moment later.
    expect(fmt(sessionize([ev('a', resumed, t(0)), ev('a', paused, t(1)), ev('a', resumed, t(1, 1)), ev('a', paused, t(3))], windowEnd: end)), 'a 0-180');
  });

  test('events out of order are sorted first', () {
    expect(fmt(sessionize([ev('a', paused, t(10)), ev('a', resumed, t(0))], windowEnd: end)), 'a 0-600');
  });

  test('events with the same timestamp keep Android\'s order, so every run splits visits the same way', () {
    // A screen switch inside one app: PAUSED and RESUMED in the same millisecond. Many of them (a long list is
    // sorted by an unstable algorithm) in Android's order.
    final events = <UsageEvent>[];
    for (var i = 0; i < 100; i++) {
      final b = t(i * 10);
      events
        ..add(ev('a', resumed, b))
        ..add(ev('a', paused, b.add(const Duration(minutes: 1))))
        ..add(ev('a', resumed, b.add(const Duration(minutes: 1))))
        ..add(ev('a', paused, b.add(const Duration(minutes: 2))))
        ..add(ev('android', screenOff, b.add(const Duration(minutes: 3))));
    }
    final s = sessionize(events.reversed.toList().reversed.toList(), windowEnd: t(2000));
    expect(s, hasLength(100));
    expect(s.every((x) => x.end.difference(x.start) == const Duration(minutes: 2)), isTrue);
  });
}
