import 'dart:convert';

import '../../core/api.dart';
import '../../core/config.dart';
import '../../core/kv.dart';
import '../collector.dart';
import 'sessionize.dart';
import 'usage_channel.dart';

/// Android screen time: the last 7 days of app sessions (the 15-minute quick run: the last 6 hours), sent in the Mac
/// helper's format to `/api/ingest/screentime` (`platform: 'android'`). Android keeps these events for about a week.
class ScreenTimeCollector implements Collector {
  ScreenTimeCollector(this.usage, this.kv, {required this.appVersion, required this.osBuild, this.window = const Duration(days: 7)});

  final UsageSource usage;
  final KeyValueStore kv;
  final String appVersion;
  final String? osBuild;

  /// Sessions starting in this window are sent...
  final Duration window;

  /// ...but events are read from a day earlier, so a visit the window's edge cuts (screens of one app are joined
  /// into one session, keyed by its first start) is always built from its true first piece, and never sent again
  /// under a later start.
  Duration get _lookBack => window + const Duration(days: 1);

  /// The dashboard keeps at most 20 icons per upload; the rest go next run.
  static const maxIcons = 20;
  static const _kSentIcons = 'screentime.sentIcons';

  @override
  String get key => 'screentime';
  @override
  String get label => 'Screen time';

  @override
  Future<CollectResult> run(Api api, Config config, {DateTime? now}) async {
    if (!await usage.hasAccess()) {
      return const CollectResult(ok: false, problem: 'Usage access is off', action: 'usage_access');
    }
    final end = (now ?? DateTime.now()).toUtc();
    final events = await usage.queryEvents(end.subtract(_lookBack), end);
    final home = await usage.homePackage();
    final from = end.subtract(window);
    final sessions = sessionize(events, windowEnd: end, ignore: {?home}).where((s) => !s.start.isBefore(from)).toList();
    final pkgs = {for (final s in sessions) s.pkg}.toList()..sort();
    final names = pkgs.isEmpty ? <String, String>{} : await usage.labels(pkgs);

    final sent = await _sentIcons();
    final icons = <String, String>{};
    for (final p in pkgs.where((p) => !sent.contains(p))) {
      if (icons.length >= maxIcons) break;
      final png = await usage.iconPng(p);
      if (png != null && png.isNotEmpty) icons[p] = base64Encode(png);
    }

    double sec(DateTime d) => d.millisecondsSinceEpoch / 1000;
    final body = {
      'helperVersion': 'android-app/$appVersion',
      'sentAt': end.millisecondsSinceEpoch ~/ 1000,
      'devices': [
        {
          'id': config.installId,
          'name': config.deviceName,
          'platform': 'android',
          'osBuild': osBuild,
          'source': 'usagestats',
          'sessions': [for (final s in sessions) {'bundleId': s.pkg, 'start': sec(s.start), 'end': sec(s.end)}],
        },
      ],
      'names': {for (final p in pkgs) if (names[p] != null && names[p] != p) p: names[p]},
      'icons': icons,
    };
    try {
      await api.post('/api/ingest/screentime', body);
    } on ApiException catch (e) {
      return CollectResult(ok: false, problem: "The dashboard refused the upload (${e.status}): ${e.message}");
    } on ApiUnreachable {
      return const CollectResult(ok: false, problem: "Couldn't reach the dashboard — will try again next hour");
    }
    if (icons.isNotEmpty) await kv.set(_kSentIcons, jsonEncode([...sent, ...icons.keys]));
    final span = window.inDays >= 1 && window.inHours % 24 == 0 ? plural(window.inDays, 'day') : plural(window.inHours, 'hour');
    return CollectResult(ok: true, summary: 'Sent ${plural(sessions.length, 'session')} from the last $span');
  }

  Future<Set<String>> _sentIcons() async {
    final raw = await kv.get(_kSentIcons);
    return raw == null ? <String>{} : (jsonDecode(raw) as List).cast<String>().toSet();
  }
}
