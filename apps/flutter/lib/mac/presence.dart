import '../core/api.dart';
import '../core/time.dart';
import 'mac_channel.dart';
import 'mac_runtime.dart';

/// Tells the dashboard, once a minute, whether the Mac is in use (seconds since the last input), whether video is
/// playing, and whether Hearth's reminder listener is open and macOS lets it show notifications (spec §7.1). The server routes desk reminders to the Mac
/// only while these say it is in use and listening.
///
/// A ping that fails is dropped: a stale one is worth nothing, so there is no outbox. Only a change between
/// answering and failing is logged, not every minute.
class PresenceJob implements MacJob {
  PresenceJob({required this.channel, required this.api, required this.now, required this.listening, this.log});

  final MacChannel channel;
  final Future<Api?> Function() api;
  final DateTime Function() now;
  final bool Function() listening;
  final void Function(String line)? log;
  bool? _ok;

  @override
  Future<void> step() async {
    final a = await api();
    if (a == null) return;
    final at = now();
    try {
      final idle = await channel.idleSeconds();
      final video = await channel.videoPlaying();
      // A stream nobody can see (notifications not allowed) is not listening: the server should pick the phone.
      final shown = listening() && await channel.notifyAuth(ask: false) == 'authorized';
      await a.post('/api/ingest/presence', {'at': isoWithOffset(at), 'idleSec': idle.clamp(0, 86400), 'video': video, 'listening': shown});
      _state(true, null);
    } catch (e) {
      _state(false, e);
    }
  }

  void _state(bool ok, Object? e) {
    if (ok == _ok) return;
    _ok = ok;
    log?.call(ok ? 'presence: the dashboard answered' : 'presence: failing (${e.runtimeType}), retrying every minute');
  }
}
