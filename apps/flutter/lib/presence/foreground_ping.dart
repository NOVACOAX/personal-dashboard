import 'dart:async';

import 'package:flutter/widgets.dart';

import '../core/api.dart';
import '../core/time.dart';

/// The phones' "in use now" ping (spec §7.6): `{at, idleSec: 0, video: false}` to `/api/ingest/presence` when Hearth
/// comes to the foreground and every [every] while it stays there. It stops the moment Hearth leaves the foreground
/// (paused, inactive, hidden, detached). Background runs (WorkManager, BGAppRefresh) never ping: a ping counts as use,
/// and one from the background could keep after-bed reminders firing all night (Review Focus 5).
///
/// A failed ping is dropped; the next one tries again. Not used on the Mac, whose Hearth reports real idle time.
class ForegroundPing with WidgetsBindingObserver {
  ForegroundPing({required this.api, required this.now, this.every = const Duration(seconds: 60), AppLifecycleState? Function()? lifecycle})
      : _lifecycle = lifecycle ?? (() => WidgetsBinding.instance.lifecycleState);

  final Future<Api?> Function() api;
  final DateTime Function() now;
  final Duration every;

  /// The app's lifecycle state now (null before the engine reported one).
  final AppLifecycleState? Function() _lifecycle;
  Timer? _timer;
  bool _attached = false;

  void attach() {
    if (_attached) return;
    _attached = true;
    WidgetsBinding.instance.addObserver(this);
    final s = _lifecycle();
    // Only an explicit resumed: a background launch (HealthKit delivery, BGAppRefresh) builds the app with no state
    // yet, and must never ping. A later resume comes through didChangeAppLifecycleState.
    if (s == AppLifecycleState.resumed) _start();
  }

  void detach() {
    if (_attached) WidgetsBinding.instance.removeObserver(this);
    _attached = false;
    _stop();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _start();
    } else {
      _stop();
    }
  }

  void _start() {
    if (_timer != null) return;
    unawaited(_ping());
    _timer = Timer.periodic(every, (_) => unawaited(_ping()));
  }

  void _stop() {
    _timer?.cancel();
    _timer = null;
  }

  Future<void> _ping() async {
    try {
      final a = await api();
      if (a == null) return;
      await a.post('/api/ingest/presence', {'at': isoWithOffset(now()), 'idleSec': 0, 'video': false});
    } catch (_) {
      // Dropped: a minute-old ping is worth nothing.
    }
  }
}
