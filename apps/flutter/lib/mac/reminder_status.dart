import 'dart:convert';

import '../core/api.dart';
import '../core/kv.dart';
import 'mac_runtime.dart';

/// `GET /api/reminders/status`: whether reminders are quiet now and until when, and the eye-break settings.
class ReminderStatus {
  const ReminderStatus({required this.quiet, this.reason, this.until, required this.eyeOn, required this.everyMin, required this.resetAwayMin});

  /// Spec §8's defaults, for a Mac that never reached the dashboard.
  static const defaults = ReminderStatus(quiet: false, eyeOn: true, everyMin: 20, resetAwayMin: 5);

  final bool quiet;

  /// `paused`, `quiet hours` or `quiet event`.
  final String? reason;
  final DateTime? until;
  final bool eyeOn;
  final int everyMin;
  final int resetAwayMin;

  static ReminderStatus? fromJson(Object? j) {
    if (j is! Map) return null;
    final eye = j['eyeBreaks'];
    final e = eye is Map ? eye : const {};
    int n(Object? v, int d) => v is num && v > 0 ? v.toInt() : d;
    return ReminderStatus(
      quiet: j['quiet'] == true,
      reason: j['reason'] as String?,
      until: DateTime.tryParse(j['until'] as String? ?? ''),
      eyeOn: e['on'] != false,
      everyMin: n(e['everyMin'], 20),
      resetAwayMin: n(e['resetAwayMin'], 5),
    );
  }
}

/// The dashboard's reminder status, refreshed every 2 minutes and kept in kv, so eye breaks still keep quiet hours
/// while the dashboard can't be reached (Review Focus 4). A cached quiet status counts only until its `until`.
class ReminderStatusRepo implements MacJob {
  ReminderStatusRepo({required this.api, required this.kv});

  final Future<Api?> Function() api;
  final KeyValueStore kv;
  static const key = 'reminders.status';
  Map<String, dynamic>? _cached;
  bool _loaded = false;

  @override
  Future<void> step() => refresh();

  Future<void> refresh() async {
    await _load();
    try {
      final a = await api();
      if (a == null) return;
      final j = await a.get('/api/reminders/status');
      if (ReminderStatus.fromJson(j) == null) return;
      _cached = j;
      await kv.set(key, jsonEncode(j));
    } catch (_) {
      // Unreachable: the cached status stands.
    }
  }

  Future<void> _load() async {
    if (_loaded) return;
    _loaded = true;
    try {
      final raw = await kv.get(key);
      if (raw != null && _cached == null) _cached = jsonDecode(raw) as Map<String, dynamic>;
    } catch (_) {
      // A broken cache is the same as none.
    }
  }

  /// The status at [now]: the cached one, except a quiet whose `until` has passed reads as not quiet.
  ReminderStatus current(DateTime now) {
    final s = ReminderStatus.fromJson(_cached) ?? ReminderStatus.defaults;
    final until = s.until;
    if (s.quiet && until != null && !now.isBefore(until)) {
      return ReminderStatus(quiet: false, eyeOn: s.eyeOn, everyMin: s.everyMin, resetAwayMin: s.resetAwayMin);
    }
    return s;
  }
}
