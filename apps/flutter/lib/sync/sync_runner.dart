import 'dart:convert';

import '../collectors/collector.dart';
import '../core/api.dart';
import '../core/config.dart';
import '../core/db.dart';
import '../core/outbox.dart';
import '../habits/habits_repo.dart';

/// One collector's line on the status screen.
class CollectorReport {
  const CollectorReport({
    required this.key,
    required this.label,
    required this.at,
    required this.ok,
    this.summary = '',
    this.problem,
    this.action,
    this.lastOkAt,
    this.lastOkSummary,
  });

  final String key, label;
  final DateTime at;
  final bool ok;
  final String summary;
  final String? problem, action;

  /// The last run that worked, kept when a later run fails ("Last sent yesterday 21:40").
  final DateTime? lastOkAt;
  final String? lastOkSummary;

  Map<String, dynamic> toJson() => {
        'key': key,
        'label': label,
        'at': at.toIso8601String(),
        'ok': ok,
        'summary': summary,
        'problem': problem,
        'action': action,
        'lastOkAt': lastOkAt?.toIso8601String(),
        'lastOkSummary': lastOkSummary,
      };

  static CollectorReport fromJson(Map<String, dynamic> j) => CollectorReport(
        key: j['key'] as String,
        label: j['label'] as String,
        at: DateTime.parse(j['at'] as String),
        ok: j['ok'] == true,
        summary: (j['summary'] as String?) ?? '',
        problem: j['problem'] as String?,
        action: j['action'] as String?,
        lastOkAt: j['lastOkAt'] == null ? null : DateTime.parse(j['lastOkAt'] as String),
        lastOkSummary: j['lastOkSummary'] as String?,
      );
}

class SyncReport {
  const SyncReport({required this.at, required this.items, this.outboxSent = 0, this.outboxFailed = 0, this.offline = false, this.via});
  final DateTime at;
  final List<CollectorReport> items;
  final int outboxSent, outboxFailed;

  /// The dashboard couldn't be reached at all.
  final bool offline;

  /// The address that answered (Tailscale or the home network), or null.
  final String? via;

  bool get allOk => !offline && items.every((i) => i.ok);

  Map<String, dynamic> toJson() => {
        'at': at.toIso8601String(),
        'items': items.map((i) => i.toJson()).toList(),
        'outboxSent': outboxSent,
        'outboxFailed': outboxFailed,
        'offline': offline,
        'via': via,
      };

  static SyncReport fromJson(Map<String, dynamic> j) => SyncReport(
        at: DateTime.parse(j['at'] as String),
        items: [for (final i in j['items'] as List) CollectorReport.fromJson(i as Map<String, dynamic>)],
        outboxSent: (j['outboxSent'] as int?) ?? 0,
        outboxFailed: (j['outboxFailed'] as int?) ?? 0,
        offline: j['offline'] == true,
        via: j['via'] as String?,
      );
}

/// Drains the outbox, then runs every collector, each on its own: one failing (a permission turned off, a crash)
/// never stops the others. The report is kept for the status screen and the home screen.
class SyncRunner {
  SyncRunner(this.collectors, this.outbox, this.db, {DateTime Function()? clock, this.habits}) : _clock = clock ?? DateTime.now;

  final List<Collector> collectors;
  final Outbox outbox;

  /// Drains the taps (handling a refused timer start) and refreshes today's habits after the run.
  final HabitsRepo? habits;
  final AppDb db;
  final DateTime Function() _clock;

  static const _kReport = 'sync.lastReport';

  /// Run on open or resume only when the last run is older than this.
  static const minGap = Duration(minutes: 15);

  Future<SyncReport> runAll(Api api, Config config) async {
    final at = _clock().toUtc();
    final previous = {for (final i in (await lastReport())?.items ?? const <CollectorReport>[]) i.key: i};
    final drained = habits != null ? await habits!.drainWith(api) : await outbox.drain(api);
    final items = <CollectorReport>[];
    for (final c in collectors) {
      CollectResult r;
      try {
        r = await c.run(api, config, now: at);
      } catch (e) {
        r = CollectResult(ok: false, problem: 'Something went wrong: $e');
      }
      final before = previous[c.key];
      items.add(CollectorReport(
        key: c.key,
        label: c.label,
        at: at,
        ok: r.ok,
        summary: r.summary,
        problem: r.problem,
        action: r.action,
        lastOkAt: r.ok ? at : before?.lastOkAt,
        lastOkSummary: r.ok ? r.summary : before?.lastOkSummary,
      ));
    }
    // Today's habits for the app and its widgets, after the taps went out (none of it if the dashboard is away).
    if (habits != null && !(api.unreachable && api.activeBase == null)) await habits!.refreshWith(api);
    final report = SyncReport(
      at: at,
      items: items,
      outboxSent: drained.sent,
      outboxFailed: drained.failed,
      // Offline only when a request found no address; collectors all skipped (permissions off) is not offline.
      offline: api.unreachable && api.activeBase == null,
      via: api.activeBase?.toString(),
    );
    await DbKv(db).set(_kReport, jsonEncode(report.toJson()));
    return report;
  }

  Future<SyncReport?> lastReport() async {
    final raw = await DbKv(db).get(_kReport);
    return raw == null ? null : SyncReport.fromJson(jsonDecode(raw) as Map<String, dynamic>);
  }

  Future<bool> due() async {
    final last = await lastReport();
    return last == null || _clock().toUtc().difference(last.at) > minGap;
  }
}
