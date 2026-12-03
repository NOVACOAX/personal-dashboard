import 'dart:async';
import 'dart:io';

import '../habits/habits_repo.dart';
import 'mac_channel.dart';

/// Periodic work Hearth does on the Mac while it runs (the helper's move-over, the iPhone re-sign check).
abstract class MacJob {
  Future<void> step();
}

/// What keeps Hearth working with no window on the Mac, which has no WorkManager: a sync now and every hour (every 2
/// minutes while the last one found no dashboard), on wake from sleep and when the network comes back; the
/// [quickJobs] (today's habits) every 2 minutes, so a glass added on the web or a phone shows within 5; and the
/// [jobs] every 5 minutes. A 30-second ticker checks the clock, so a Mac that slept through the hour syncs at its
/// next tick.
///
/// The [presenceJobs] (the presence ping) run every [presenceEvery], each given up after [presenceLimit]: a minute's
/// ping is worth nothing a minute later.
///
/// The four lanes run side by side, each one at a time: a sync that hangs (a request lost across a sleep) never holds up
/// the habits refresh, and each is given up after [limit], so nothing stays stuck until Hearth restarts.
class MacRuntime {
  MacRuntime({
    required this.channel,
    required this.sync,
    required this.drainWidgets,
    required this.now,
    this.every = const Duration(hours: 1),
    this.retryEvery = const Duration(minutes: 2),
    this.quickEvery = const Duration(minutes: 2),
    this.jobEvery = const Duration(minutes: 5),
    this.tickEvery = const Duration(seconds: 30),
    this.limit = const Duration(minutes: 2),
    this.jobs = const [],
    this.quickJobs = const [],
    this.presenceJobs = const [],
    this.presenceEvery = const Duration(seconds: 60),
    this.presenceLimit = const Duration(seconds: 20),
    this.onTick = const [],
    this.networkUp,
    this.log,
    this.ticker = true,
  });

  final MacChannel channel;

  /// Sends what waits and refreshes everything; true when the dashboard answered.
  final Future<bool> Function() sync;

  /// Moves the widgets' queued taps into the outbox, so the sync sends them.
  final Future<void> Function() drainWidgets;
  final DateTime Function() now;
  final Duration every, retryEvery, quickEvery, jobEvery, tickEvery, limit, presenceEvery, presenceLimit;
  final List<MacJob> jobs, quickJobs, presenceJobs;

  /// Run on every tick (the eye-break clock), each guarded: one that throws is logged once, never stops the tick.
  final List<Future<void> Function()> onTick;
  final _tickFailing = <int>{};
  final Stream<bool>? networkUp;

  /// Writes a line to Hearth's log (`~/Library/Logs/Hearth.log`): only changes and failures, not every tick.
  final void Function(String line)? log;

  /// False in tests, which call [tick] themselves.
  final bool ticker;

  /// A tick that comes this much before a run is due still runs it: the ticker and the run times share a phase, so
  /// "due at the next tick" never slips to the one after.
  static const _slack = Duration(seconds: 2);

  DateTime? _lastSync, _lastQuick, _lastJobs, _lastPresence;
  bool? _lastOk;
  Future<void>? _running, _quickRunning, _jobsRunning, _presenceRunning;
  final _subs = <StreamSubscription<Object?>>[];
  Timer? _timer;

  Future<void> start() async {
    try {
      await channel.registerLoginItem();
    } catch (_) {
      // The Login Items card shows it; nothing else depends on it.
    }
    _subs.add(channel.events.where((e) => e.kind == 'wake').listen((_) {
      log?.call('woke from sleep: syncing');
      unawaited(syncNow());
    }));
    final net = networkUp;
    if (net != null) _subs.add(net.where((up) => up).listen((_) => unawaited(syncNow())));
    if (ticker) _timer = Timer.periodic(tickEvery, (_) => unawaited(tick()));
    final t = now();
    await Future.wait([syncNow(), runQuick(t), runJobs(t), runPresence(t)]);
  }

  void stop() {
    _timer?.cancel();
    for (final s in _subs) {
      unawaited(s.cancel());
    }
    _subs.clear();
  }

  bool _due(DateTime? last, Duration gap, DateTime t) => last == null || !t.isBefore(last.add(gap).subtract(_slack));

  /// Runs what is due: the sync, the 2-minute refresh and the 5-minute jobs, side by side.
  Future<void> tick() async {
    final t = now();
    await Future.wait([
      if (_due(_lastSync, _lastOk == false ? retryEvery : every, t)) syncNow(),
      if (_due(_lastQuick, quickEvery, t)) runQuick(t),
      if (_due(_lastJobs, jobEvery, t)) runJobs(t),
      if (_due(_lastPresence, presenceEvery, t)) runPresence(t),
      for (var i = 0; i < onTick.length; i++) _hook(i),
    ]);
  }

  /// One sync at a time: a trigger while one runs joins it, unless it has run past [limit] (then it is given up and
  /// a new one starts). The hour counts from the start of the last sync.
  Future<void> syncNow() => _running ??= () async {
        _lastSync = now();
        try {
          final ok = await () async {
            try {
              await drainWidgets();
            } catch (_) {
              // A bad widget queue never stops the sync.
            }
            return sync();
          }()
              .timeout(limit);
          if (ok != _lastOk) log?.call(ok ? 'sync: the dashboard answered' : 'sync: no dashboard, trying again in ${retryEvery.inMinutes} minutes');
          _lastOk = ok;
        } on TimeoutException {
          log?.call('sync: still running after ${limit.inSeconds} s, given up');
          _lastOk = false;
        } catch (e) {
          log?.call('sync failed: $e');
          _lastOk = false;
        } finally {
          _running = null;
        }
      }();

  Future<void> runQuick([DateTime? at]) => _quickRunning ??= _run('refresh', quickJobs, () => _lastQuick = at ?? now()).whenComplete(() => _quickRunning = null);
  Future<void> runJobs([DateTime? at]) => _jobsRunning ??= _run('job', jobs, () => _lastJobs = at ?? now()).whenComplete(() => _jobsRunning = null);

  Future<void> _hook(int i) async {
    try {
      await onTick[i]().timeout(limit);
      _tickFailing.remove(i);
    } catch (e) {
      if (_tickFailing.add(i)) log?.call('tick hook $i failed: ${e.runtimeType}');
    }
  }

  Future<void> runPresence([DateTime? at]) => _presenceRunning ??=
      _run('presence', presenceJobs, () => _lastPresence = at ?? now(), presenceLimit).whenComplete(() => _presenceRunning = null);

  Future<void> _run(String what, List<MacJob> list, void Function() mark, [Duration? within]) async {
    mark();
    final max = within ?? limit;
    for (final j in list) {
      try {
        await j.step().timeout(max);
      } on TimeoutException {
        log?.call('$what ${j.runtimeType}: still running after ${max.inSeconds} s, given up');
      } catch (e) {
        // One job's failure is its own card's business; the others still run.
        log?.call('$what ${j.runtimeType} failed: $e');
      }
    }
  }
}

/// Refreshes today's habits from the dashboard (one small request), so a glass added on a phone or the web shows in
/// the Mac window and widgets within 5 minutes, not at the next hourly sync (spec §4: no different number from the phone).
class HabitsRefreshJob implements MacJob {
  HabitsRefreshJob(this.habits, {this.log});
  final HabitsRepo habits;
  final void Function(String line)? log;
  bool? _offline;

  @override
  Future<void> step() async {
    await habits.refresh();
    if (habits.offline == _offline) return;
    _offline = habits.offline;
    log?.call(habits.offline ? 'habits: no dashboard' : 'habits: refreshed via ${habits.via}');
  }
}

/// Appends a line to `~/Library/Logs/Hearth.log`, the file the Swift side writes its launches to (`HearthLog`).
void hearthLog(String line) {
  try {
    final home = Platform.environment['HOME'];
    if (home == null) return;
    File('$home/Library/Logs/Hearth.log').writeAsStringSync('${DateTime.now().toUtc().toIso8601String()} $line\n', mode: FileMode.append);
  } catch (_) {
    // A log that can't be written never stops Hearth.
  }
}
