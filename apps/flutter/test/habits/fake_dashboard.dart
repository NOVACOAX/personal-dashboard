import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';

import 'fixtures.dart';

/// A tiny stand-in for the dashboard's habits API: keeps glasses and ticks by client id, answers today from them.
class FakeDashboard {
  bool online = true;
  final glasses = <String>[]; // client ids, not undone
  final ticks = <String>[];
  final requests = <String>[];
  Map<String, dynamic>? timer;

  /// Answer a timer start with this 409 message instead.
  String? clashWith;
  int todayCalls = 0;

  /// The `/api/today` glance answer.
  Map<String, dynamic> glance = const {'date': '2026-11-23', 'tiles': []};
  final plantsWatered = <int>{};

  List<String> get posts => requests.where((r) => !r.startsWith('GET')).toList();

  Future<http.Response> handle(http.Request r) async {
    if (!online) throw http.ClientException('offline');
    final body = r.body.isEmpty ? <String, dynamic>{} : jsonDecode(r.body) as Map<String, dynamic>;
    requests.add('${r.method} ${r.url.path}');
    final p = r.url.path;
    if (r.method == 'GET' && p == '/api/habits/today') {
      todayCalls++;
      return _json(todayJson(
        water: glasses.length * 250,
        waterIds: [...glasses],
        stretchDone: ticks.isNotEmpty,
        stretchIds: [...ticks],
        timer: timer,
        date: r.url.queryParameters['date'] ?? '2026-11-23',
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
    final hist = RegExp(r'^/api/habits/(\d+)/history$').firstMatch(p);
    if (r.method == 'GET' && hist != null) {
      final t = todayJson(water: glasses.length * 250, waterIds: [...glasses]);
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
      timer = {'bookId': body['bookId'], 'title': 'Phone Book', 'startedAt': body['at'], 'startPage': 10, 'pausedAt': null, 'needsPage': false};
      return _json(timer!);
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
    return _json({'ok': true});
  }

  static http.Response _json(Object o) => http.Response(jsonEncode(o), 200, headers: {'content-type': 'application/json'});

  Api api() => Api(const Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'i').withUrls([Uri.parse('https://a.ts.net')]), client: MockClient(handle));
}
