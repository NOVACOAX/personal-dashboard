import 'dart:async';
import 'dart:convert';

import '../app/format.dart';
import '../core/api.dart';
import '../core/kv.dart';

/// One of the web Today's six tiles: minutes (or a count, for steps) and its 30-day average.
class TileView {
  const TileView({required this.key, required this.minutes, required this.count, required this.avg30, required this.better, required this.note});
  final String key;
  final num? minutes, count, avg30;

  /// 'more', 'less' or 'neutral': which way is good.
  final String better;
  final String note;

  factory TileView.fromJson(Map<String, dynamic> j) => TileView(
        key: j['key'] as String,
        minutes: j['minutes'] as num?,
        count: j['count'] as num?,
        avg30: j['avg30'] as num?,
        better: j['better'] as String? ?? 'neutral',
        note: j['note'] as String? ?? '',
      );
}

typedef TopApp = ({String name, String device, int minutes, bool doom});
typedef StripPiece = ({String lane, int startMin, int endMin});

/// The Mac's "slightly more" of the day (build 4 spec §3.2): the web Today's tiles, top apps, the day as a strip,
/// coding and reading, built from `/api/today` and `/api/timeline/day`. Also what the Mac widgets show.
class DayExtras {
  const DayExtras({
    required this.tiles,
    required this.topApps,
    required this.doom,
    required this.strip,
    required this.coding,
    required this.readingMinutes,
    required this.stepsByHour,
    required this.fetchedAt,
  });

  final List<TileView> tiles;
  final List<TopApp> topApps;
  final ({int appMinutes, int webMinutes, int limitMin}) doom;
  final List<StripPiece> strip;
  final List<({String name, int minutes})> coding;
  final int readingMinutes;
  final List<int> stepsByHour;

  /// When the dashboard gave this answer (shown as "Updated 14:05").
  final DateTime fetchedAt;

  static const stripLanes = ['coding', 'music', 'watching', 'reading'];

  factory DayExtras.fromJson(Map<String, dynamic> today, Map<String, dynamic> day, DateTime fetchedAt) {
    final screen = (today['screen'] as Map?)?.cast<String, dynamic>() ?? const {};
    final doom = (screen['doom'] as Map?)?.cast<String, dynamic>() ?? const {};
    final apps = [
      for (final a in (screen['apps'] as List? ?? const []).cast<Map<String, dynamic>>())
        (name: a['name'] as String, device: a['device'] as String, minutes: (a['minutes'] as num).round(), doom: a['doom'] == true),
    ]..sort((a, b) => b.minutes.compareTo(a.minutes));

    final date = DateTime.parse(day['date'] as String? ?? today['date'] as String);
    final midnight = DateTime(date.year, date.month, date.day);
    StripPiece? piece(String lane, String start, String? end) {
      int at(String iso) => DateTime.parse(iso).toLocal().difference(midnight).inMinutes.clamp(0, 1440);
      final s = at(start), e = end == null ? s : at(end);
      return s < e ? (lane: lane, startMin: s, endMin: e) : null;
    }

    final lanes = (day['lanes'] as List? ?? const []).cast<Map<String, dynamic>>();
    final strip = <StripPiece>[];
    var reading = 0;
    for (final l in lanes) {
      final key = l['key'] as String;
      if (key == 'reading') reading = (l['minutes'] as num? ?? 0).round();
      for (final b in (l['blocks'] as List? ?? const []).cast<Map<String, dynamic>>()) {
        final lane = stripLanes.contains(key) ? key : (b['doom'] == true ? 'doom' : null);
        if (lane == null) continue;
        final p = piece(lane, b['start'] as String, b['end'] as String?);
        if (p != null) strip.add(p);
      }
    }
    for (final s in (day['stays'] as List? ?? const []).cast<Map<String, dynamic>>()) {
      final p = piece(s['isHome'] == true ? 'home' : 'away', s['start'] as String, s['end'] as String?);
      if (p != null) strip.add(p);
    }

    final byHour = ((today['steps'] as Map?)?['byHour'] as List?)?.map((n) => (n as num).round()).toList();
    return DayExtras(
      tiles: [for (final t in (today['tiles'] as List? ?? const []).cast<Map<String, dynamic>>()) TileView.fromJson(t)],
      topApps: apps.take(5).toList(),
      doom: (
        appMinutes: (doom['appMinutes'] as num? ?? 0).round(),
        webMinutes: (doom['webMinutes'] as num? ?? 0).round(),
        limitMin: (doom['limitMin'] as num? ?? 60).round(),
      ),
      strip: strip,
      coding: [
        for (final p in (((today['coding'] as Map?)?['projects'] as List?) ?? const []).cast<Map<String, dynamic>>())
          (name: p['name'] as String, minutes: (p['minutes'] as num).round()),
      ],
      readingMinutes: reading,
      stepsByHour: byHour != null && byHour.length == 24 ? byHour : List.filled(24, 0),
      fetchedAt: fetchedAt,
    );
  }

  TileView? tile(String key) => tiles.where((t) => t.key == key).firstOrNull;
}

/// Fetches and caches [DayExtras]. Refreshed by the Mac runtime on every sync; offline it gives the last answer,
/// with its own time, never nothing once there was one.
class DayExtrasRepo {
  DayExtrasRepo({required this.api, required this.kv, required this.now});
  final Future<Api?> Function() api;
  final KeyValueStore kv;
  final DateTime Function() now;

  static const cacheKey = 'mac.dayExtras';
  final _changes = StreamController<DayExtras?>.broadcast();

  /// Today's last answer; one from another day is none (offline past midnight, yesterday's numbers aren't today's).
  Future<DayExtras?> cached() async {
    final raw = await kv.get(cacheKey);
    if (raw == null) return null;
    try {
      final j = jsonDecode(raw) as Map<String, dynamic>;
      final at = DateTime.parse(j['fetchedAt'] as String);
      final n = now();
      if (at.year != n.year || at.month != n.month || at.day != n.day) return null;
      return DayExtras.fromJson(
        (j['today'] as Map).cast<String, dynamic>(),
        (j['day'] as Map).cast<String, dynamic>(),
        DateTime.parse(j['fetchedAt'] as String),
      );
    } catch (_) {
      return null;
    }
  }

  Future<DayExtras?> refresh() async {
    final a = await api();
    if (a == null) return cached();
    final n = now();
    final date = '${n.year}-${two(n.month)}-${two(n.day)}';
    try {
      final today = await a.get('/api/today?date=$date');
      final day = await a.get('/api/timeline/day?date=$date');
      final x = DayExtras.fromJson(today, day, n);
      await kv.set(cacheKey, jsonEncode({'fetchedAt': n.toIso8601String(), 'today': today, 'day': day}));
      _changes.add(x);
      return x;
    } on ApiUnreachable {
      return cached();
    } on ApiException {
      return cached();
    }
  }

  /// The cached answer now, then each fresh one.
  Stream<DayExtras?> view() async* {
    yield await cached();
    yield* _changes.stream;
  }
}
