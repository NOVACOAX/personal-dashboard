import 'dart:async';
import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

import '../core/api.dart';
import '../core/kv.dart';
import 'mac_channel.dart';
import 'mac_runtime.dart';

/// Where the Mac's reminder listener stands (the Reminders card shows it).
/// - [notSetUp]: the dashboard has no ntfy set up (503 from `/api/reminders/me`).
/// - [noKind]: this Mac's kind isn't set in Settings › Reminders (409).
/// - [connecting]: asking `/me`, or waiting for ntfy to answer.
/// - [listening]: ntfy answered 200 and the stream is open.
/// - [failing]: ntfy or the dashboard can't be reached, or the stream dropped; retrying.
enum ListenerState { notSetUp, noKind, connecting, listening, failing }

/// The ntfy login `/api/reminders/me` gives this Mac: its own topic and a read-only token for it.
class NtfyLogin {
  const NtfyLogin(this.url, this.topic, this.token);
  final String url, topic, token;

  Map<String, String> toJson() => {'ntfyUrl': url, 'topic': topic, 'token': token};
  static NtfyLogin? fromJson(Object? j) {
    if (j is! Map) return null;
    final u = j['ntfyUrl'], t = j['topic'], k = j['token'];
    return u is String && t is String && k is String ? NtfyLogin(u, t, k) : null;
  }
}

/// One shown reminder: its dashboard id (from a button's URL) and its buttons' URLs, to POST when one is pressed.
class _Shown {
  _Shown(this.reminderId, this.actions, this.at);
  final int? reminderId;
  final List<String> actions;
  final DateTime at;

  Map<String, Object?> toJson() => {'r': reminderId, 'actions': actions, 'at': at.toIso8601String()};
  static _Shown? fromJson(Object? j) {
    if (j is! Map) return null;
    final at = DateTime.tryParse(j['at'] as String? ?? '');
    if (at == null) return null;
    return _Shown(j['r'] as int?, [for (final a in (j['actions'] as List? ?? const [])) a as String], at);
  }
}

/// Mac Hearth's reminders (spec §7.1): one long-lived ntfy stream to the Mac's own topic, each message shown as a
/// macOS notification with the same buttons. A button POSTs the message's own signed action URL (the dashboard's
/// act route is public; no token goes with it).
///
/// [listening] is what the presence ping reports, so the server routes to the Mac only while this stream is open
/// (Review Focus 1). A message is shown once (its ntfy id is remembered across reconnects and restarts) and only
/// while it is under 10 minutes old, so a Mac waking after hours never pops old reminders (Review Focus 2).
///
/// The ntfy token stays in the keychain ([secrets]); the log names states, never the topic or the token.
class ReminderListener {
  ReminderListener({
    required this.api,
    required this.client,
    required this.channel,
    required this.kv,
    required this.secrets,
    required this.now,
    this.log,
    this.backoff = const [Duration(seconds: 5), Duration(seconds: 15), Duration(seconds: 60), Duration(minutes: 2)],
    this.silenceLimit = const Duration(seconds: 150),
    this.retryTapAfter = const Duration(seconds: 10),
  });

  final Future<Api?> Function() api;

  /// A new client per stream, so closing it ends the stream at once.
  final http.Client Function() client;
  final MacChannel channel;
  final KeyValueStore kv;
  final FlutterSecureStorage secrets;
  final DateTime Function() now;
  final void Function(String line)? log;

  /// Waits between reconnects; the last one repeats.
  final List<Duration> backoff;

  /// ntfy sends a keepalive every 45 s: this long with nothing means the stream is dead (a half-open connection after
  /// the network changed), so it reconnects.
  final Duration silenceLimit;
  final Duration retryTapAfter;

  static const kNtfy = 'reminders.ntfy';
  static const kSeen = 'reminders.seenIds';
  static const kShown = 'reminders.shown';
  static const maxSeen = 200;
  static const maxAge = Duration(minutes: 10);

  /// A missing or failing `/me` waits this long before asking again (the kind may be set any time).
  static const _askAgain = Duration(minutes: 2);

  ListenerState _state = ListenerState.connecting;
  String? _problem;
  final _changes = StreamController<ListenerState>.broadcast();
  bool _stopped = true;
  int _gen = 0;
  int _attempt = 0;
  http.Client? _open;
  StreamSubscription<String>? _lines;
  StreamSubscription<MacEvent>? _taps;
  Timer? _retry, _silence;
  List<String>? _seen;
  Map<String, _Shown>? _shown;
  Future<void>? _connecting;

  /// When a walk reminder was last shown here: an eye break due within 2 minutes of it gives way (spec §5.3).
  DateTime? walkShownAt;

  bool get listening => _state == ListenerState.listening;
  ListenerState get state => _state;

  /// What went wrong, for the card's line (no addresses, no tokens).
  String? get problem => _problem;
  Stream<ListenerState> get changes => _changes.stream;

  /// The reminder ids of the notifications still showing, by ntfy id (for [ReminderClearJob]).
  Future<Map<String, int>> shownReminders() async => {
    for (final e in (await _shownMap()).entries)
      if (e.value.reminderId != null) e.key: e.value.reminderId!,
  };

  Future<void> start() async {
    if (!_stopped) return;
    _stopped = false;
    _taps = channel.events
        .where((e) => e.kind == 'notification' && e.tap != null)
        .listen((e) => unawaited(_onTap(e.tap!)));
    // Taps reach Dart from now on, even with no window (Hearth runs as a login item with none).
    try {
      await channel.notificationsReady();
    } catch (e) {
      _logState('taps not connected (${e.runtimeType})');
    }
    await _connect();
  }

  /// Drops the stream and connects again at once (on wake, when the network comes back).
  Future<void> reconnect() async {
    if (_stopped) return;
    _attempt = 0;
    await _close();
    await _connect();
  }

  Future<void> stop() async {
    _stopped = true;
    await _close();
    await _taps?.cancel();
    _taps = null;
  }

  Future<void> _close() async {
    _gen++;
    _retry?.cancel();
    _silence?.cancel();
    await _lines?.cancel();
    _lines = null;
    _open?.close();
    _open = null;
    _connecting = null;
  }

  void _set(ListenerState s, [String? problem]) {
    final changed = s != _state || problem != _problem;
    _state = s;
    _problem = problem;
    if (changed) _changes.add(s);
  }

  void _logState(String line) => log?.call('reminders: $line');

  Future<void> _connect() {
    final running = _connecting;
    if (running != null) return running;
    late final Future<void> f;
    f = _connectOnce().whenComplete(() {
      // Only this connect's own guard: a newer connect may have replaced it.
      if (identical(_connecting, f)) _connecting = null;
    });
    return _connecting = f;
  }

  Future<void> _connectOnce() async {
    final gen = _gen;
    _set(ListenerState.connecting);
    final login = await _login(gen);
    if (gen != _gen || _stopped) return;
    if (login == null) return; // _login set the state and the retry
    final since = (await _seenIds()).lastOrNull ?? '10m';
    final c = client();
    _open = c;
    final req = http.Request(
      'GET',
      Uri.parse(
        '${login.url.replaceAll(RegExp(r'/+$'), '')}/${login.topic}/json',
      ).replace(queryParameters: {'since': since}),
    )..headers['authorization'] = 'Bearer ${login.token}';
    final http.StreamedResponse res;
    try {
      res = await c.send(req);
    } catch (e) {
      if (gen == _gen) _dropped("can't reach ntfy (${e.runtimeType})");
      return;
    }
    if (gen != _gen || _stopped) return;
    if (res.statusCode != 200) {
      unawaited(res.stream.drain<void>().catchError((_) {}));
      _dropped('ntfy answered ${res.statusCode}');
      return;
    }
    _attempt = 0;
    _set(ListenerState.listening);
    _logState('listening');
    _armSilence(gen);
    _lines = res.stream
        .transform(utf8.decoder)
        .transform(const LineSplitter())
        .listen(
          (line) {
            if (gen != _gen) return;
            _armSilence(gen);
            unawaited(_onLine(line));
          },
          onError: (Object e) {
            if (gen == _gen) _dropped('stream dropped (${e.runtimeType})');
          },
          onDone: () {
            if (gen == _gen) _dropped('stream dropped');
          },
          cancelOnError: true,
        );
  }

  void _armSilence(int gen) {
    _silence?.cancel();
    _silence = Timer(silenceLimit, () {
      if (gen == _gen) _dropped('nothing from ntfy for ${silenceLimit.inSeconds} s');
    });
  }

  /// The stream ended or never opened: not listening, and a reconnect after the next backoff step.
  void _dropped(String why) {
    if (_stopped) return;
    _gen++;
    _silence?.cancel();
    unawaited(_lines?.cancel());
    _lines = null;
    _open?.close();
    _open = null;
    final wait = backoff[_attempt.clamp(0, backoff.length - 1)];
    _attempt++;
    _set(ListenerState.failing, "Can't reach ntfy — retrying");
    _logState('$why, retrying in ${_human(wait)}');
    _later(wait);
  }

  void _later(Duration wait) {
    _retry?.cancel();
    _retry = Timer(wait, () {
      if (!_stopped) unawaited(_connect());
    });
  }

  static String _human(Duration d) => d.inSeconds < 60 ? '${d.inSeconds} s' : '${d.inMinutes} min';

  /// `/api/reminders/me`, kept in the keychain so a restart without the dashboard still listens. Null when there is
  /// nothing to listen with (the state and the next try are set).
  Future<NtfyLogin?> _login(int gen) async {
    final stored = NtfyLogin.fromJson(_decode(await _read(kNtfy)));
    final a = await api();
    if (gen != _gen) return null;
    if (a == null) {
      _set(ListenerState.notSetUp, 'Hearth is not set up');
      _later(_askAgain);
      return null;
    }
    try {
      final j = await a.get('/api/reminders/me');
      // A newer connect started meanwhile: this answer is not ours to act on.
      if (gen != _gen) return null;
      final login = NtfyLogin.fromJson(j);
      if (login == null) throw const FormatException('bad /me answer');
      if (stored?.token != login.token || stored?.topic != login.topic || stored?.url != login.url) {
        await secrets.write(key: kNtfy, value: jsonEncode(login.toJson()));
      }
      return login;
    } on ApiException catch (e) {
      if (gen != _gen) return null;
      if (e.status == 409 || e.status == 503) {
        final kind = e.status == 409 ? ListenerState.noKind : ListenerState.notSetUp;
        if (kind != _state) {
          _logState(e.status == 409 ? "this Mac's kind isn't set" : "reminders aren't set up on the server");
        }
        _set(
          kind,
          e.status == 409 ? "Set this Mac's kind in Settings › Reminders" : "Reminders aren't set up on the server",
        );
        _later(_askAgain);
        return null;
      }
      if (stored != null) return stored;
      _dropped('the dashboard answered ${e.status}');
      return null;
    } catch (e) {
      if (gen != _gen) return null;
      if (stored != null) return stored;
      _dropped("can't reach the dashboard (${e.runtimeType})");
      return null;
    }
  }

  Future<String?> _read(String key) async {
    try {
      return await secrets.read(key: key);
    } catch (_) {
      return null;
    }
  }

  static Object? _decode(String? s) {
    if (s == null) return null;
    try {
      return jsonDecode(s);
    } on FormatException {
      return null;
    }
  }

  Future<List<String>> _seenIds() async => _seen ??= [
    for (final v in (_decode(await kv.get(kSeen)) as List?) ?? const [])
      if (v is String) v,
  ];

  Future<Map<String, _Shown>> _shownMap() async {
    if (_shown != null) return _shown!;
    final j = _decode(await kv.get(kShown));
    final m = <String, _Shown>{};
    if (j is Map) {
      for (final e in j.entries) {
        final s = _Shown.fromJson(e.value);
        if (s != null && e.key is String) m[e.key as String] = s;
      }
    }
    return _shown = m;
  }

  Future<void> _saveShown() async {
    final m = await _shownMap();
    final cutoff = now().subtract(const Duration(days: 1));
    m.removeWhere((_, s) => s.at.isBefore(cutoff));
    await kv.set(kShown, jsonEncode({for (final e in m.entries) e.key: e.value.toJson()}));
  }

  Future<void> _onLine(String line) async {
    final j = _decode(line);
    if (j is! Map || j['event'] != 'message') return;
    final id = j['id'];
    final time = j['time'];
    if (id is! String || time is! int) return;
    final seen = await _seenIds();
    if (seen.contains(id)) return;
    seen.add(id);
    if (seen.length > maxSeen) seen.removeRange(0, seen.length - maxSeen);
    await kv.set(kSeen, jsonEncode(seen));
    final sent = DateTime.fromMillisecondsSinceEpoch(time * 1000);
    if (now().difference(sent) > maxAge) return;

    final actions = [
      for (final a in (j['actions'] as List? ?? const []))
        if (a is Map && a['action'] == 'http' && a['url'] is String)
          (label: a['label'] as String? ?? 'Open', url: a['url'] as String),
    ];
    int? reminderId;
    for (final a in actions) {
      reminderId ??= int.tryParse(Uri.tryParse(a.url)?.queryParameters['r'] ?? '');
    }
    final title = j['title'] as String? ?? 'Hearth';
    final a = await api();
    final click = a?.config.urls.firstOrNull?.toString();
    (await _shownMap())[id] = _Shown(reminderId, [for (final x in actions) x.url], now());
    await _saveShown();
    try {
      await channel.notify(
        id: id,
        title: title,
        body: j['message'] as String? ?? '',
        buttons: [for (var i = 0; i < actions.length; i++) NotifyButton('a$i', actions[i].label)],
        clickUrl: click,
      );
    } catch (e) {
      _logState('a notification could not be shown (${e.runtimeType})');
    }
    if (await _isWalk(a, reminderId, title)) walkShownAt = now();
  }

  /// The history row's kind when the reminder is known there, else the title the walk rule uses.
  Future<bool> _isWalk(Api? a, int? reminderId, String title) async {
    if (a != null && reminderId != null) {
      try {
        final rows = (await a.get('/api/reminders/history?days=1'))['reminders'] as List? ?? const [];
        for (final r in rows) {
          if (r is Map && r['id'] == reminderId) return r['kind'] == 'walk';
        }
      } catch (_) {
        // Fall back to the title.
      }
    }
    return title == 'Walk';
  }

  Future<void> _onTap(NotificationTap tap) async {
    final buttonId = tap.buttonId;
    if (buttonId == null || !buttonId.startsWith('a')) return; // a tap on the body: Swift opened the dashboard
    final shown = (await _shownMap())[tap.id];
    final i = int.tryParse(buttonId.substring(1));
    if (shown == null || i == null || i < 0 || i >= shown.actions.length) {
      _logState('a button on a notification Hearth no longer knows');
      await channel.withdraw([tap.id]);
      return;
    }
    final url = Uri.parse(shown.actions[i]);
    for (var attempt = 0; attempt < 2; attempt++) {
      final c = client();
      try {
        // The URL is signed and is its own auth: no token goes with it.
        final res = await c.post(url).timeout(const Duration(seconds: 20));
        if (res.statusCode >= 400) _logState('a button answered ${res.statusCode}');
        break;
      } catch (e) {
        if (attempt == 1) {
          _logState('a button could not reach the dashboard (${e.runtimeType})');
        } else {
          await Future<void>.delayed(retryTapAfter);
        }
      } finally {
        if (!identical(c, _open)) c.close();
      }
    }
    await _forget([tap.id]);
  }

  /// Withdraws these notifications and forgets them.
  Future<void> _forget(List<String> ids) async {
    await channel.withdraw(ids);
    final m = await _shownMap();
    for (final id in ids) {
      m.remove(id);
    }
    await _saveShown();
  }
}

/// Every 2 minutes: withdraws a reminder that was answered elsewhere (a button on a phone, a glass logged, the walk
/// taken), so the Mac doesn't keep showing it (spec §5.7: one tap clears it everywhere).
class ReminderClearJob implements MacJob {
  ReminderClearJob(this.listener);
  final ReminderListener listener;

  /// Outcomes that mean "done": `ignored` and `failed` stay, since a late tap still counts.
  static const _done = {'acted', 'snoozed', 'cleared'};

  @override
  Future<void> step() async {
    final shown = await listener.shownReminders();
    if (shown.isEmpty) return;
    final a = await listener.api();
    if (a == null) return;
    final rows = (await a.get('/api/reminders/history?days=1'))['reminders'] as List? ?? const [];
    final done = {
      for (final r in rows)
        if (r is Map && _done.contains(r['outcome']) && r['id'] is int) r['id'] as int,
    };
    final ids = [
      for (final e in shown.entries)
        if (done.contains(e.value)) e.key,
    ];
    if (ids.isNotEmpty) await listener._forget(ids);
  }
}
