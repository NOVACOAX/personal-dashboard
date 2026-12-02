// Eye breaks (spec §5.3): the clock's rules, all pure. "Hearth's reader isn't video" is the native side's job:
// MacChannel.videoPlaying leaves out Hearth's own pid (and caffeinate), checked by hand in build 3's Task 2; the clock
// takes `video` as given.
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/mac/eye_breaks.dart';
import 'package:personal_dashboard/mac/reminder_status.dart';

import 'fake_mac_channel.dart';

const on = ReminderStatus(quiet: false, eyeOn: true, everyMin: 20, resetAwayMin: 5);

void main() {
  late DateTime t;
  late EyeBreakClock clock;

  setUp(() {
    t = DateTime(2026, 12, 2, 10);
    clock = EyeBreakClock(now: () => t);
  });

  /// Steps every 30 s for [d], with these inputs; the decisions that came out.
  List<EyeBreakDecision> run(Duration d, {int idle = 5, bool video = false, ReminderStatus status = on, DateTime? walk, int Function(Duration)? idleAt}) {
    final out = <EyeBreakDecision>[];
    for (var e = Duration.zero; e < d; e += const Duration(seconds: 30)) {
      t = t.add(const Duration(seconds: 30));
      out.add(clock.step(idleSec: idleAt?.call(e) ?? idle, video: video, status: status, walkShownAt: walk));
    }
    return out;
  }

  int shows(List<EyeBreakDecision> l) => l.where((d) => d == EyeBreakDecision.show).length;

  test('shows after 20 min of steady use, not at 19', () {
    clock.step(idleSec: 5, video: false, status: on);
    expect(shows(run(const Duration(minutes: 19))), 0);
    expect(clock.nextAt, t.add(const Duration(minutes: 1)));
    expect(run(const Duration(minutes: 1)).last, EyeBreakDecision.show);
    // After a show the count restarts.
    expect(shows(run(const Duration(minutes: 19))), 0);
    expect(shows(run(const Duration(minutes: 1))), 1);
  });

  test('5 min away restarts the count; 4 min away does not', () {
    clock.step(idleSec: 5, video: false, status: on);
    expect(shows(run(const Duration(minutes: 15))), 0);
    // 4 min with no input: idle climbs to 240 s.
    expect(shows(run(const Duration(minutes: 4), idleAt: (e) => e.inSeconds + 30)), 0);
    // The 15 min still count: a show well before 20 more minutes.
    expect(shows(run(const Duration(minutes: 6))), 1);

    clock = EyeBreakClock(now: () => t);
    clock.step(idleSec: 5, video: false, status: on);
    run(const Duration(minutes: 15));
    run(const Duration(minutes: 6), idleAt: (e) => e.inSeconds + 30); // idle reaches 300+
    expect(shows(run(const Duration(minutes: 19))), 0);
    expect(shows(run(const Duration(minutes: 1))), 1);
  });

  test('video holds the count and never shows', () {
    clock.step(idleSec: 5, video: false, status: on);
    run(const Duration(minutes: 15));
    expect(shows(run(const Duration(minutes: 40), video: true, idle: 900)), 0);
    expect(clock.nextAt, isNull);
    // Held, not reset: 5 more minutes of use is enough.
    expect(shows(run(const Duration(minutes: 5))), 1);
  });

  test('quiet hours, pause and a quiet event: no show, count restarts after', () {
    for (final reason in ['quiet hours', 'paused', 'quiet event']) {
      clock = EyeBreakClock(now: () => t);
      clock.step(idleSec: 5, video: false, status: on);
      run(const Duration(minutes: 15));
      final quiet = ReminderStatus(quiet: true, reason: reason, until: t.add(const Duration(hours: 1)), eyeOn: true, everyMin: 20, resetAwayMin: 5);
      expect(shows(run(const Duration(minutes: 30), status: quiet)), 0, reason: reason);
      expect(clock.nextAt, isNull);
      expect(shows(run(const Duration(minutes: 19))), 0, reason: reason);
      expect(shows(run(const Duration(minutes: 1))), 1, reason: reason);
    }
  });

  test('a walk shown in the last 2 min replaces the eye break', () {
    clock.step(idleSec: 5, video: false, status: on);
    run(const Duration(minutes: 19, seconds: 30));
    final walk = t;
    expect(shows(run(const Duration(minutes: 1), walk: walk)), 0);
    // The count restarted with the walk.
    expect(shows(run(const Duration(minutes: 18), walk: walk)), 0);
    expect(shows(run(const Duration(minutes: 4), walk: walk)), 1);
  });

  test('a sleep gap longer than resetAwayMin counts as away', () {
    clock.step(idleSec: 5, video: false, status: on);
    run(const Duration(minutes: 15));
    t = t.add(const Duration(minutes: 40)); // asleep: no steps
    expect(clock.step(idleSec: 2, video: false, status: on), EyeBreakDecision.none);
    expect(shows(run(const Duration(minutes: 19))), 0);
    expect(shows(run(const Duration(minutes: 1))), 1);
  });

  test('settings from status: everyMin 30 waits 30 min; eyeOn false never shows', () {
    const thirty = ReminderStatus(quiet: false, eyeOn: true, everyMin: 30, resetAwayMin: 5);
    clock.step(idleSec: 5, video: false, status: thirty);
    expect(shows(run(const Duration(minutes: 29), status: thirty)), 0);
    expect(shows(run(const Duration(minutes: 1), status: thirty)), 1);
    const off = ReminderStatus(quiet: false, eyeOn: false, everyMin: 20, resetAwayMin: 5);
    expect(shows(run(const Duration(hours: 2), status: off)), 0);
    expect(clock.nextAt, isNull);
  });

  test('EyeBreakJob shows "Eye break" with the plain text and withdraws it a minute later', () async {
    final channel = FakeMacChannel()..idle = 3;
    final job = EyeBreakJob(
      channel: channel,
      clock: clock,
      status: (_) => on,
      walkShownAt: () => null,
      now: () => t,
      withdrawAfter: Duration.zero,
    );
    await job.step();
    for (var i = 0; i < 40; i++) {
      t = t.add(const Duration(seconds: 30));
      await job.step();
    }
    expect(channel.shown, hasLength(1));
    expect(channel.shown.single.title, 'Eye break');
    expect(channel.shown.single.body, 'Look 20 feet away for 20 seconds.');
    expect(channel.shown.single.id, startsWith('eye-'));
    expect(channel.shown.single.buttons, isEmpty);
    await Future<void>.delayed(Duration.zero);
    expect(channel.withdrawn, [channel.shown.single.id]);
  });
}
