import 'dart:async';
import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/mac/reminder_listener.dart';

import 'fake_mac_channel.dart';

const ntfyToken = 'tk_secret_never_logged';
const topic = 'pd-mac-abc123';

/// The dashboard (`/me`, `/history`), ntfy's JSON stream and the action URLs, in one fake client.
class FakeNet extends http.BaseClient {
  int meStatus = 200;
  bool meUnreachable = false;

  /// When set, the n-th /me waits for its completer, which gives its status.
  List<Completer<int>> meGates = [];
  int _meCalls = 0;
  List<Map<String, Object?>> history = [];
  final requests = <http.BaseRequest>[];
  final posts = <http.BaseRequest>[];
  int postStatus = 200;
  StreamController<List<int>>? stream;
  Completer<int>? ntfyAnswer;

  void line(Map<String, Object?> j) => stream!.add(utf8.encode('${jsonEncode(j)}\n'));

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    requests.add(request);
    final u = request.url;
    if (u.path == '/api/reminders/me') {
      if (meUnreachable) throw http.ClientException('unreachable', u);
      final n = _meCalls++;
      final status = n < meGates.length ? await meGates[n].future : meStatus;
      final body = status == 200
          ? jsonEncode({'ntfyUrl': 'https://ntfy.example', 'topic': topic, 'token': ntfyToken})
          : jsonEncode({'statusMessage': 'nope'});
      return http.StreamedResponse(Stream.value(utf8.encode(body)), status);
    }
    if (u.path == '/api/reminders/history') {
      return http.StreamedResponse(Stream.value(utf8.encode(jsonEncode({'reminders': history}))), 200);
    }
    if (u.host == 'ntfy.example') {
      final status = await (ntfyAnswer ??= Completer<int>()).future;
      ntfyAnswer = null;
      if (status != 200) return http.StreamedResponse(const Stream.empty(), status);
      stream = StreamController<List<int>>();
      return http.StreamedResponse(stream!.stream, 200);
    }
    posts.add(request);
    return http.StreamedResponse(Stream.value(utf8.encode('{"ok":true}')), postStatus);
  }

  @override
  void close() {}
}

Map<String, Object?> msg(String id, DateTime time, {String title = 'Water', String text = '2 of 8 glasses.', int r = 41}) => {
      'id': id,
      'time': time.millisecondsSinceEpoch ~/ 1000,
      'event': 'message',
      'topic': topic,
      'title': title,
      'message': text,
      'actions': [
        {'id': 'x1', 'action': 'http', 'label': '+1 glass', 'url': 'https://dash.example/api/reminders/act?r=$r&a=glass&s=sig1', 'method': 'POST', 'clear': true},
        {'id': 'x2', 'action': 'http', 'label': 'Snooze 30 min', 'url': 'https://dash.example/api/reminders/act?r=$r&a=snooze&s=sig2', 'method': 'POST', 'clear': true},
      ],
    };

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeNet net;
  late FakeMacChannel channel;
  late MemoryKv kv;
  late DateTime now;
  final logged = <String>[];

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    net = FakeNet();
    channel = FakeMacChannel();
    kv = MemoryKv();
    now = DateTime(2026, 12, 2, 14);
    logged.clear();
  });

  ReminderListener listener() => ReminderListener(
        api: () async => Api(
            const Config(urls: [], token: 'pd_device', deviceName: 'mac', installId: 'i').withUrls([Uri.parse('https://dash.example')]),
            client: net),
        client: () => net,
        channel: channel,
        kv: kv,
        secrets: const FlutterSecureStorage(),
        now: () => now,
        log: logged.add,
        backoff: const [Duration(hours: 1)],
        retryTapAfter: Duration.zero,
      );

  Future<void> settle() => pumpEventQueue(times: 50);

  test('listening is false until ntfy answers 200, true while the stream is open, false when it ends (RF1)', () async {
    final l = listener();
    unawaited(l.start());
    await settle();
    expect(l.listening, isFalse);
    expect(l.state, ListenerState.connecting);
    final ntfy = net.requests.last;
    expect(ntfy.url.path, '/$topic/json');
    expect(ntfy.headers['authorization'], 'Bearer $ntfyToken');
    net.ntfyAnswer!.complete(200);
    await settle();
    expect(l.listening, isTrue);
    expect(l.state, ListenerState.listening);
    await net.stream!.close();
    await settle();
    expect(l.listening, isFalse);
    expect(l.state, ListenerState.failing);
    await l.stop();
  });

  test('a refused stream (403) is not listening', () async {
    final l = listener();
    unawaited(l.start());
    await settle();
    net.ntfyAnswer!.complete(403);
    await settle();
    expect(l.listening, isFalse);
    expect(l.state, ListenerState.failing);
    await l.stop();
  });

  test('409 from /me shows noKind and never opens a stream', () async {
    net.meStatus = 409;
    final l = listener();
    await l.start();
    await settle();
    expect(l.state, ListenerState.noKind);
    expect(l.listening, isFalse);
    expect(net.requests.where((r) => r.url.host == 'ntfy.example'), isEmpty);
    await l.stop();
  });

  test('503 from /me is notSetUp; unreachable with nothing stored is failing', () async {
    net.meStatus = 503;
    final a = listener();
    await a.start();
    await settle();
    expect(a.state, ListenerState.notSetUp);
    await a.stop();
    net.meUnreachable = true;
    final b = listener();
    await b.start();
    await settle();
    expect(b.state, ListenerState.failing);
    await b.stop();
  });

  test('the /me answer is kept, so a restart without the dashboard still listens', () async {
    final a = listener();
    unawaited(a.start());
    await settle();
    net.ntfyAnswer!.complete(200);
    await settle();
    await a.stop();
    net.meUnreachable = true;
    final b = listener();
    unawaited(b.start());
    await settle();
    net.ntfyAnswer!.complete(200);
    await settle();
    expect(b.listening, isTrue);
    await b.stop();
  });

  test('a cached message older than 10 min is not shown; a fresh one is, once, even when the stream replays it after a reconnect (RF2)', () async {
    final l = listener();
    unawaited(l.start());
    await settle();
    net.ntfyAnswer!.complete(200);
    await settle();
    net.line({'id': 'k1', 'time': now.millisecondsSinceEpoch ~/ 1000, 'event': 'keepalive', 'topic': topic});
    net.line(msg('old1', now.subtract(const Duration(minutes: 11))));
    net.line(msg('new1', now.subtract(const Duration(minutes: 2))));
    await settle();
    expect(channel.shown.map((s) => s.id), ['new1']);
    final shown = channel.shown.single;
    expect(shown.title, 'Water');
    expect(shown.body, '2 of 8 glasses.');
    expect(shown.buttons.map((b) => (b.id, b.label)), [('a0', '+1 glass'), ('a1', 'Snooze 30 min')]);
    expect(shown.clickUrl, 'https://dash.example');

    unawaited(l.reconnect());
    await settle();
    net.ntfyAnswer!.complete(200);
    await settle();
    net.line(msg('old1', now.subtract(const Duration(minutes: 11))));
    net.line(msg('new1', now.subtract(const Duration(minutes: 2))));
    await settle();
    expect(channel.shown.map((s) => s.id), ['new1']);
    await l.stop();
  });

  test('seen ids survive a restart (kv)', () async {
    final a = listener();
    unawaited(a.start());
    await settle();
    net.ntfyAnswer!.complete(200);
    await settle();
    net.line(msg('m1', now));
    await settle();
    await a.stop();
    final b = listener();
    unawaited(b.start());
    await settle();
    net.ntfyAnswer!.complete(200);
    await settle();
    net.line(msg('m1', now));
    await settle();
    expect(channel.shown.map((s) => s.id), ['m1']);
    await b.stop();
  });

  test('the first connection asks for since=10m; the reconnect asks for since=<last id>', () async {
    final l = listener();
    unawaited(l.start());
    await settle();
    expect(net.requests.last.url.queryParameters['since'], '10m');
    net.ntfyAnswer!.complete(200);
    await settle();
    net.line(msg('m7', now));
    await settle();
    unawaited(l.reconnect());
    await settle();
    expect(net.requests.last.url.queryParameters['since'], 'm7');
    await l.stop();
  });

  test('a button tap POSTs the exact action URL without an Authorization header and withdraws the notification', () async {
    final l = listener();
    unawaited(l.start());
    await settle();
    net.ntfyAnswer!.complete(200);
    await settle();
    net.line(msg('m1', now));
    await settle();
    channel.tap('m1', 'a1');
    await settle();
    expect(net.posts, hasLength(1));
    expect(net.posts.single.method, 'POST');
    expect(net.posts.single.url.toString(), 'https://dash.example/api/reminders/act?r=41&a=snooze&s=sig2');
    expect(net.posts.single.headers.keys.map((k) => k.toLowerCase()), isNot(contains('authorization')));
    expect(channel.withdrawn, ['m1']);
    await l.stop();
  });

  test('start tells the Mac side taps can come now, without waiting for the window', () async {
    final l = listener();
    unawaited(l.start());
    await settle();
    expect(channel.calls, contains('notificationsReady'));
    await l.stop();
  });

  test('a stale connect that ends after a newer one opened leaves the newer stream alone', () async {
    net.meGates = [Completer<int>(), Completer<int>()];
    final l = listener();
    unawaited(l.start());
    await settle();
    unawaited(l.reconnect());
    await settle();
    net.meGates[1].complete(200);
    await settle();
    net.ntfyAnswer!.complete(200);
    await settle();
    expect(l.listening, isTrue);
    // The first /me answers late with 409: it must not touch the newer, open stream.
    net.meGates[0].complete(409);
    await settle();
    expect(l.state, ListenerState.listening);
    expect(l.listening, isTrue);
    expect(net.requests.where((r) => r.url.host == 'ntfy.example'), hasLength(1));
    await l.stop();
  });

  test('a tap still works after Hearth restarted', () async {
    final a = listener();
    unawaited(a.start());
    await settle();
    net.ntfyAnswer!.complete(200);
    await settle();
    net.line(msg('m1', now));
    await settle();
    await a.stop();
    final b = listener();
    unawaited(b.start());
    await settle();
    channel.tap('m1', 'a0');
    await settle();
    expect(net.posts.single.url.queryParameters['a'], 'glass');
    await b.stop();
  });

  test('a walk reminder sets walkShownAt', () async {
    net.history = [
      {'id': 52, 'kind': 'walk', 'outcome': null},
    ];
    final l = listener();
    unawaited(l.start());
    await settle();
    net.ntfyAnswer!.complete(200);
    await settle();
    expect(l.walkShownAt, isNull);
    net.line(msg('w1', now, title: 'Walk', text: 'Sitting 55 min. Time for a walk?', r: 52));
    await settle();
    expect(l.walkShownAt, now);
    await l.stop();
  });

  test('ReminderClearJob withdraws a shown reminder whose outcome is now cleared', () async {
    final l = listener();
    unawaited(l.start());
    await settle();
    net.ntfyAnswer!.complete(200);
    await settle();
    net.line(msg('m1', now, r: 41));
    net.line(msg('m2', now, r: 42));
    await settle();
    final job = ReminderClearJob(l);
    net.history = [
      {'id': 41, 'kind': 'water', 'outcome': null},
      {'id': 42, 'kind': 'water', 'outcome': null},
    ];
    await job.step();
    expect(channel.withdrawn, isEmpty);
    net.history = [
      {'id': 41, 'kind': 'water', 'outcome': 'cleared'},
      {'id': 42, 'kind': 'water', 'outcome': null},
    ];
    await job.step();
    expect(channel.withdrawn, ['m1']);
    await l.stop();
  });

  test('the ntfy token and topic never appear in a log line', () async {
    final l = listener();
    unawaited(l.start());
    await settle();
    net.ntfyAnswer!.complete(200);
    await settle();
    await net.stream!.close();
    await settle();
    unawaited(l.reconnect());
    await settle();
    net.ntfyAnswer!.complete(401);
    await settle();
    await l.stop();
    expect(logged, isNotEmpty);
    for (final line in logged) {
      expect(line, isNot(contains(ntfyToken)));
      expect(line, isNot(contains(topic)));
    }
  });
}
