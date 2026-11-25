import 'dart:async';

import '../habits/habits_repo.dart';
import 'mac_channel.dart';

/// Periodic work Hearth does on the Mac while it runs (the helper's move-over, the iPhone re-sign check).
abstract class MacJob {
  Future<void> step();
}

/// What keeps Hearth working with no window on the Mac, which has no WorkManager: a sync now and every hour, on wake
/// from sleep and when the network comes back, and the [jobs] every 5 minutes. A one-minute ticker checks the clock,
/// so a Mac that slept through the hour syncs at its next tick.
class MacRuntime {
  MacRuntime({
    required this.channel,
    required this.sync,
    required this.drainWidgets,
    required this.now,
    this.every = const Duration(hours: 1),
    this.jobEvery = const Duration(minutes: 5),
    this.jobs = const [],
    this.networkUp,
    this.ticker = true,
  });

  final MacChannel channel;
  final Future<void> Function() sync;

  /// Moves the widgets' queued taps into the outbox, so the sync sends them.
  final Future<void> Function() drainWidgets;
  final DateTime Function() now;
  final Duration every, jobEvery;
  final List<MacJob> jobs;
  final Stream<bool>? networkUp;

  /// False in tests, which call [tick] themselves.
  final bool ticker;

  DateTime? _lastSync, _lastJobs;
  Future<void>? _running;
  final _subs = <StreamSubscription<Object?>>[];
  Timer? _timer;

  Future<void> start() async {
    try {
      await channel.registerLoginItem();
    } catch (_) {
      // The Login Items card shows it; nothing else depends on it.
    }
    _subs.add(channel.events.where((e) => e.kind == 'wake').listen((_) => unawaited(syncNow())));
    final net = networkUp;
    if (net != null) _subs.add(net.where((up) => up).listen((_) => unawaited(syncNow())));
    if (ticker) _timer = Timer.periodic(const Duration(minutes: 1), (_) => unawaited(tick()));
    await syncNow();
    await runJobs();
  }

  void stop() {
    _timer?.cancel();
    for (final s in _subs) {
      unawaited(s.cancel());
    }
    _subs.clear();
  }

  /// Runs what is due: the hourly sync and the 5-minute jobs.
  Future<void> tick() async {
    final t = now();
    if (_lastSync == null || !t.isBefore(_lastSync!.add(every))) await syncNow();
    if (_lastJobs == null || !t.isBefore(_lastJobs!.add(jobEvery))) await runJobs();
  }

  /// One sync at a time: a trigger while one runs joins it. The hour counts from the start of the last sync.
  Future<void> syncNow() => _running ??= () async {
        _lastSync = now();
        try {
          try {
            await drainWidgets();
          } catch (_) {
            // A bad widget queue never stops the sync.
          }
          await sync();
        } catch (_) {
          // The sync's own report says what failed; the next trigger tries again.
        } finally {
          _running = null;
        }
      }();

  Future<void> runJobs() async {
    _lastJobs = now();
    for (final j in jobs) {
      try {
        await j.step();
      } catch (_) {
        // One job's failure is its own card's business; the others still run.
      }
    }
  }
}

/// Refreshes today's habits from the dashboard (one small request), so a glass added on a phone shows in the Mac
/// window and widgets within minutes, not at the next hourly sync (spec §4: no different number from the phone).
class HabitsRefreshJob implements MacJob {
  HabitsRefreshJob(this.habits);
  final HabitsRepo habits;

  @override
  Future<void> step() async => habits.refresh();
}
