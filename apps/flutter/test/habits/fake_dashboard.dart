import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';

import 'fixtures.dart';

/// A tiny stand-in for the dashboard's habits API: keeps glasses and ticks by client id, answers today from them.
/// A 1×1 PNG, as a cover.
final onePixelPng = base64Decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');

class FakeDashboard {
  bool online = true;

  /// Chirp Journal is connected: the Journaling habit is in the list.
  bool journal = false;
  final glasses = <String>[]; // client ids, not undone
  final ticks = <String>[];
  final requests = <String>[];

  /// Client ids of the iPhone's app events it got (`/api/ingest/app-event`), each once.
  final appEvents = <String>[];
  Map<String, dynamic>? timer;

  /// Answer a timer start with this 409 message instead.
  String? clashWith;
  int todayCalls = 0;

  /// `/api/habits/today` answers 503.
  bool failToday = false;

  /// The dashboard does the next POST, then the answer is lost on the way back.
  bool loseNextAnswer = false;

  /// Paper books being read (`/api/books`).
  List<Map<String, dynamic>> books = [
    {'id': 2, 'title': 'The Overstory', 'authors': ['Richard Powers'], 'progressPage': 212, 'pages': 300, 'cover': '/api/images/openlibrary/1', 'source': 'physical', 'status': 'reading'},
    {'id': 3, 'title': 'Piranesi', 'authors': ['Susanna Clarke'], 'progressPage': 64, 'source': 'physical', 'status': 'reading'},
  ];

  /// The `/api/today` glance answer.
  Map<String, dynamic> glance = const {'date': '2026-11-23', 'tiles': []};
  final plantsWatered = <int>{};

  List<String> get posts => requests.where((r) => !r.startsWith('GET')).toList();

  Future<http.Response> handle(http.Request r) async {
    if (!online) throw http.ClientException('offline');
    final body = r.body.isEmpty ? <String, dynamic>{} : jsonDecode(r.body) as Map<String, dynamic>;
    requests.add('${r.method} ${r.url.path}');
    final p = r.url.path;
    if (r.method == 'GET' && p == '/api/habits/today' && failToday) return http.Response('{"statusMessage":"busy"}', 503);
    if (r.method == 'GET' && p == '/api/habits/today') {
      todayCalls++;
      return _json(todayJson(
        water: glasses.length * 250,
        waterIds: [...glasses],
        stretchDone: ticks.isNotEmpty,
        stretchIds: [...ticks],
        timer: timer,
        date: r.url.queryParameters['date'] ?? '2026-11-23',
        journal: journal,
        plants: plantsWatered.isEmpty
            ? null
            : [
                {'id': 11, 'name': 'Basil', 'everyDays': 2, 'lastWatered': '2026-11-23', 'dueInDays': 2},
                {'id': 12, 'name': 'Fern', 'everyDays': 3, 'lastWatered': '2026-11-23', 'dueInDays': 3},
                {'id': 13, 'name': 'Monstera', 'everyDays': 7, 'lastWatered': '2026-11-19', 'dueInDays': 3},
              ],
      ));
    }
    if (r.method == 'GET' && p == '/api/today') return _json(glance);
    if (r.method == 'GET' && p == '/api/books') return _json({'books': books, 'counts': {}});
    if (r.method == 'GET' && p.startsWith('/api/images/')) return http.Response.bytes(onePixelPng, 200, headers: {'content-type': 'image/png'});
    if (r.method != 'GET' && loseNextAnswer) {
      loseNextAnswer = false;
      await handleQuietly(r, body);
      throw http.ClientException('connection reset');
    }
    final hist = RegExp(r'^/api/habits/(\d+)/history$').firstMatch(p);
    if (r.method == 'GET' && hist != null) {
      final t = todayJson(water: glasses.length * 250, waterIds: [...glasses], journal: journal);
      final habit = (t['habits'] as List).firstWhere((h) => (h as Map)['id'] == int.parse(hist[1]!));
      return _json({
        'habit': habit,
        'days': [
          {'date': '2026-11-16', 'value': 2000, 'goal': 2000, 'status': 'met'},
          {'date': '2026-11-17', 'value': 1500, 'goal': 2000, 'status': 'missed'},
          {'date': '2026-11-22', 'value': 2250, 'goal': 2000, 'status': 'met'},
          {'date': '2026-11-23', 'value': glasses.length * 250, 'goal': 2500, 'status': 'open'},
        ],
        'streak': (habit as Map)['streak'],
        'details': {
          '2026-11-16': ['08:10 · 250 ml', '12:40 · 500 ml'],
          '2026-11-22': ['Basil', 'Fern'],
        },
      });
    }
    if (p == '/api/habits/logs' && body['habitKey'] == 'plants') {
      plantsWatered.addAll([11, 12]);
      return _json({'ok': true});
    }
    if (p == '/api/habits/logs') {
      final id = body['clientId'] as String;
      if (body['habitKey'] == 'water' && !glasses.contains(id)) glasses.add(id);
      if (body['habitId'] == 6 && !ticks.contains(id)) ticks.add(id);
      return _json({'ok': true});
    }
    if (p == '/api/habits/logs/undo') {
      glasses.remove(body['target']);
      ticks.remove(body['target']);
      return _json({'ok': true});
    }
    if (p == '/api/reading/timer') {
      if (clashWith != null) return http.Response(jsonEncode({'statusMessage': 'A timer was already running for $clashWith'}), 409);
      if (timer != null) return http.Response(jsonEncode({'statusMessage': 'A timer was already running for ${timer!['title']}'}), 409);
      final b = books.firstWhere((x) => x['id'] == body['bookId'], orElse: () => {'title': 'Phone Book', 'progressPage': 10});
      timer = {'bookId': body['bookId'], 'title': b['title'], 'startedAt': body['at'], 'startPage': b['progressPage'], 'pages': b['pages'], 'pausedAt': null, 'needsPage': false};
      return _json(timer!);
    }
    if (p.startsWith('/api/reading/timer/') && body['bookId'] != null && timer != null && timer!['bookId'] != body['bookId']) {
      return http.Response(jsonEncode({'statusMessage': 'The timer running now is for ${timer!['title']}'}), 409);
    }
    if (p == '/api/reading/timer/pause') {
      if (timer != null) timer = {...timer!, 'pausedAt': timer!['pausedAt'] ?? body['at']};
      return _json(timer ?? {});
    }
    if (p == '/api/reading/timer/resume') {
      if (timer != null && timer!['pausedAt'] != null) {
        final paused = DateTime.parse(body['at'] as String).difference(DateTime.parse(timer!['pausedAt'] as String));
        timer = {...timer!, 'startedAt': DateTime.parse(timer!['startedAt'] as String).add(paused).toUtc().toIso8601String(), 'pausedAt': null, 'needsPage': false};
      }
      return _json(timer ?? {});
    }
    if (p == '/api/reading/timer/stop') {
      if (timer == null) return _json({'minutes': 0, 'pagesRead': 0}); // a replay answers like the first time
      if (body['endPage'] == null) {
        timer = {...timer!, 'pausedAt': body['at'], 'needsPage': true};
        return _json({'needsPage': true, 'timer': timer});
      }
      timer = null;
      return _json({'minutes': 40, 'pagesRead': 20});
    }
    if (p == '/api/ingest/app-event') {
      final id = body['clientId'] as String;
      if (!appEvents.contains(id)) appEvents.add(id);
      return _json({'ok': true});
    }
    return _json({'ok': true});
  }

  /// Does what a request asks without answering (the answer got lost).
  Future<void> handleQuietly(http.Request r, Map<String, dynamic> body) async {
    final copy = http.Request(r.method, r.url)..body = r.body;
    requests.removeLast();
    await handle(copy);
  }

  static http.Response _json(Object o) => http.Response(jsonEncode(o), 200, headers: {'content-type': 'application/json'});

  Api api() => Api(const Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'i').withUrls([Uri.parse('https://a.ts.net')]), client: MockClient(handle));
}
