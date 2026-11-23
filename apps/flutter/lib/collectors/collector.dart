import '../core/api.dart';
import '../core/config.dart';

/// What one collector run did, for the sync status screen.
class CollectResult {
  const CollectResult({required this.ok, this.summary = '', this.problem, this.action});

  final bool ok;

  /// What was sent, in plain words ("Sent 1,284 sessions from the last 7 days").
  final String summary;

  /// What went wrong, in plain words ("Usage access is off"), or null.
  final String? problem;

  /// A fix the status screen can offer for [problem] ('usage_access', 'health_permissions', 'health_install').
  final String? action;

  Map<String, dynamic> toJson() => {'ok': ok, 'summary': summary, 'problem': problem, 'action': action};
  static CollectResult fromJson(Map<String, dynamic> j) =>
      CollectResult(ok: j['ok'] == true, summary: (j['summary'] as String?) ?? '', problem: j['problem'] as String?, action: j['action'] as String?);
}

/// A source of phone data that uploads to the dashboard. Each run re-sends an overlapping window; the dashboard's
/// upserts make that safe (spec §7.2).
abstract class Collector {
  /// Stable id ('screentime', 'health') for stored reports.
  String get key;

  /// Shown on the status screen ("Screen time", "Health Connect").
  String get label;

  Future<CollectResult> run(Api api, Config config, {DateTime? now});
}

final _thousands = RegExp(r'\B(?=(\d{3})+(?!\d))');

/// 1284 → "1,284".
String grouped(int n) => n.toString().replaceAllMapped(_thousands, (_) => ',');

String plural(int n, String one, [String? many]) => '${grouped(n)} ${n == 1 ? one : (many ?? '${one}s')}';
