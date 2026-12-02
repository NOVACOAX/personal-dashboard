import 'dart:async';

import 'mac_channel.dart';
import 'reminder_status.dart';

enum EyeBreakDecision { none, show }

/// Eye breaks (spec §5.3): every [ReminderStatus.everyMin] minutes of steady Mac use, with no server. Pure: stepped
/// every 30 s with the input idle time, whether video plays, the reminder status and when a walk was last shown.
/// - Steady use counts while the last input was under a minute ago.
/// - Away (no input for `resetAwayMin`), or a gap that long between steps (the Mac slept), restarts the count.
/// - Video holds the count: no show, no reset.
/// - Quiet (paused, quiet hours, a quiet event) or eye breaks off: no show, and the count restarts.
/// - A walk shown in the last 2 minutes replaces the eye break, and the count restarts.
/// - After a show the count restarts. No once-an-hour limit.
class EyeBreakClock {
  EyeBreakClock({required this.now});
  final DateTime Function() now;

  static const steady = 60;
  static const walkWindow = Duration(minutes: 2);

  Duration _used = Duration.zero;
  DateTime? _last;
  DateTime? _nextAt;

  /// When the next eye break is due if use goes on; null while held, quiet or off.
  DateTime? get nextAt => _nextAt;

  EyeBreakDecision step({required int idleSec, required bool video, required ReminderStatus status, DateTime? walkShownAt}) {
    final t = now();
    final away = Duration(minutes: status.resetAwayMin);
    final gap = _last == null ? Duration.zero : t.difference(_last!);
    _last = t;
    void restart() => _used = Duration.zero;

    if (gap > away) {
      restart();
      _nextAt = null;
      return EyeBreakDecision.none;
    }
    if (status.quiet || !status.eyeOn) {
      restart();
      _nextAt = null;
      return EyeBreakDecision.none;
    }
    if (walkShownAt != null && t.difference(walkShownAt) < walkWindow && !t.isBefore(walkShownAt)) {
      restart();
      _nextAt = t.add(Duration(minutes: status.everyMin));
      return EyeBreakDecision.none;
    }
    if (video) {
      _nextAt = null;
      return EyeBreakDecision.none;
    }
    if (idleSec >= status.resetAwayMin * 60) {
      restart();
      _nextAt = null;
      return EyeBreakDecision.none;
    }
    if (idleSec < steady) _used += gap;
    final every = Duration(minutes: status.everyMin);
    if (_used >= every) {
      restart();
      _nextAt = t.add(every);
      return EyeBreakDecision.show;
    }
    _nextAt = t.add(every - _used);
    return EyeBreakDecision.none;
  }
}

/// Steps the [EyeBreakClock] from the Mac runtime's 30-second tick and shows the eye break, withdrawn a minute later.
class EyeBreakJob {
  EyeBreakJob({
    required this.channel,
    required this.clock,
    required this.status,
    required this.walkShownAt,
    required this.now,
    this.withdrawAfter = const Duration(seconds: 60),
  });

  final MacChannel channel;
  final EyeBreakClock clock;
  final ReminderStatus Function(DateTime now) status;
  final DateTime? Function() walkShownAt;
  final DateTime Function() now;
  final Duration withdrawAfter;
  bool _running = false;

  static const title = 'Eye break';
  static const body = 'Look 20 feet away for 20 seconds.';

  Future<void> step() async {
    if (_running) return;
    _running = true;
    try {
      final idle = await channel.idleSeconds();
      final video = await channel.videoPlaying();
      final d = clock.step(idleSec: idle, video: video, status: status(now()), walkShownAt: walkShownAt());
      if (d != EyeBreakDecision.show) return;
      final id = 'eye-${now().millisecondsSinceEpoch}';
      await channel.notify(id: id, title: title, body: body);
      Timer(withdrawAfter, () => unawaited(channel.withdraw([id]).catchError((_) {})));
    } finally {
      _running = false;
    }
  }
}
