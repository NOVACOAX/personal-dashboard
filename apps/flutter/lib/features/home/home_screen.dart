import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';

import '../../app/data_colors.dart';
import '../../app/deps.dart';
import '../../app/format.dart';
import '../../core/api.dart';
import '../../core/config.dart';
import '../../sync/sync_runner.dart';
import '../settings/settings_screen.dart';
import '../status/status_screen.dart';

/// Today at a glance, from the dashboard's own numbers (`/api/today`), cached so it opens instantly and offline.
/// Real habits arrive here in build 2.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.deps, required this.config, this.syncOnOpen = false});
  final AppDeps deps;
  final Config config;

  /// Sync at once (right after setup), not only when the last run is old.
  final bool syncOnOpen;
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  static const cacheKey = 'today.cache';
  Map<String, dynamic>? _today;
  DateTime? _fetchedAt;
  var _offline = false;

  /// The dashboard answered, but with an error.
  var _loadFailed = false;
  SyncReport? _report;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_start());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) unawaited(_syncIfDue());
  }

  Future<void> _start() async {
    final raw = await widget.deps.kv.get(cacheKey);
    if (raw != null) {
      final j = jsonDecode(raw) as Map<String, dynamic>;
      _today = j['today'] as Map<String, dynamic>?;
      _fetchedAt = DateTime.tryParse(j['fetchedAt'] as String? ?? '');
    }
    _report = await widget.deps.sync.lastReport();
    if (mounted) setState(() {});
    await _refresh();
    if (widget.syncOnOpen) {
      await _sync();
    } else {
      await _syncIfDue();
    }
  }

  Future<void> _refresh() async {
    try {
      final n = widget.deps.now();
      final date = '${n.year}-${two(n.month)}-${two(n.day)}';
      final today = await widget.deps.api(widget.config).get('/api/today?date=$date');
      final at = widget.deps.now();
      await widget.deps.kv.set(cacheKey, jsonEncode({'fetchedAt': at.toIso8601String(), 'today': today}));
      if (!mounted) return;
      setState(() {
        _today = today;
        _fetchedAt = at;
        _offline = false;
        _loadFailed = false;
      });
    } on ApiUnreachable {
      if (mounted) setState(() => _offline = true);
    } on ApiException {
      if (mounted) {
        setState(() {
          _offline = false;
          _loadFailed = true;
        });
      }
    }
  }

  Future<void> _syncIfDue() async {
    if (await widget.deps.sync.due()) await _sync();
  }

  Future<void> _sync() async {
    try {
      final report = await widget.deps.sync.syncNow(widget.config);
      if (!mounted) return;
      setState(() => _report = report);
    } catch (_) {
      // A failed run (e.g. the database busy) leaves the last report; the status screen shows it, and the next run
      // tries again.
    }
    await _refresh();
  }

  void _openStatus() => Navigator.of(context)
      .push(
        MaterialPageRoute(
          builder: (_) => StatusScreen(deps: widget.deps, config: widget.config),
        ),
      )
      .then((_) async {
        _report = await widget.deps.sync.lastReport();
        if (mounted) setState(() {});
      });

  Map<String, dynamic>? _tile(String key) {
    final tiles = (_today?['tiles'] as List?)?.cast<Map<String, dynamic>>() ?? const [];
    for (final t in tiles) {
      if (t['key'] == key) return t;
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final scheme = t.colorScheme;
    final colors = context.dataColors;
    final now = widget.deps.now();

    final problem = _report?.items.where((i) => !i.ok).firstOrNull;
    final (IconData chipIcon, Color chipColor, String chipText) = _offline
        ? (Icons.cloud_off, scheme.error, _fetchedAt == null ? 'Offline' : 'Offline · updated ${clock(_fetchedAt!)}')
        : _loadFailed
        ? (Icons.error_outline, scheme.error, "Couldn't load today")
        : problem != null
        ? (Icons.error_outline, scheme.error, '${problem.label} needs attention')
        : _report != null
        ? (Icons.cloud_done_outlined, colors.good, 'Synced ${clock(_report!.at)} · via ${viaName(_report!.via)}')
        : (Icons.cloud_queue, scheme.onSurfaceVariant, _fetchedAt == null ? 'Not synced yet' : 'Updated ${clock(_fetchedAt!)}');

    final steps = _tile('steps');
    final screen = _tile('screen');
    final doom = _tile('doom');
    final limit = ((_today?['screen'] as Map?)?['doom'] as Map?)?['limitMin'] as num? ?? 60;

    return Scaffold(
      appBar: AppBar(
        actions: [
          IconButton(tooltip: 'Sync', onPressed: _openStatus, icon: const Icon(Icons.sync)),
          IconButton(
            tooltip: 'Settings',
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => SettingsScreen(deps: widget.deps, config: widget.config),
              ),
            ),
            icon: const Icon(Icons.settings_outlined),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _sync,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
          children: [
            Text('Today', style: t.textTheme.headlineLarge),
            Text(longDate(now), style: t.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant)),
            const SizedBox(height: 12),
            Align(
              alignment: Alignment.centerLeft,
              child: ActionChip(
                avatar: Icon(chipIcon, color: chipColor, size: 18),
                label: Text(chipText),
                onPressed: _openStatus,
              ),
            ),
            const SizedBox(height: 12),
            _StepsCard(tile: steps, color: colors.steps),
            const SizedBox(height: 12),
            IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Expanded(
                    child: _ScreenCard(tile: screen, color: colors.screen),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: _DoomCard(tile: doom, limit: limit, color: colors.doom),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            const _HabitsPlaceholder(),
          ],
        ),
      ),
    );
  }
}

class _Metric extends StatelessWidget {
  const _Metric({required this.label, required this.color, required this.children});
  final String label;
  final Color color;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Card.filled(
      margin: EdgeInsets.zero,
      color: t.colorScheme.surfaceContainerLow,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  width: 10,
                  height: 10,
                  decoration: BoxDecoration(color: color, shape: BoxShape.circle),
                ),
                const SizedBox(width: 8),
                Flexible(
                  child: Text(label, style: t.textTheme.titleSmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                ),
              ],
            ),
            const SizedBox(height: 6),
            ...children,
          ],
        ),
      ),
    );
  }
}

class _Bar extends StatelessWidget {
  const _Bar({required this.value, required this.color});
  final double value;
  final Color color;
  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(4),
    child: LinearProgressIndicator(
      value: value.clamp(0, 1),
      minHeight: 8,
      color: color,
      backgroundColor: Theme.of(context).colorScheme.surfaceContainerHighest,
    ),
  );
}

TextStyle? _small(BuildContext c) => Theme.of(c).textTheme.bodyMedium?.copyWith(color: Theme.of(c).colorScheme.onSurfaceVariant);

class _StepsCard extends StatelessWidget {
  const _StepsCard({required this.tile, required this.color});
  final Map<String, dynamic>? tile;
  final Color color;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final count = tile?['count'] as num?;
    final avg = tile?['avg30'] as num?;
    return _Metric(
      label: 'Steps',
      color: color,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: [
            Text(count == null ? '—' : grouped(count), style: t.textTheme.displaySmall),
            if (avg != null) ...[const SizedBox(width: 8), Text('avg ${grouped(avg)}', style: _small(context))],
          ],
        ),
        const SizedBox(height: 8),
        _Bar(value: count == null || avg == null || avg == 0 ? 0 : count / avg, color: color),
        const SizedBox(height: 6),
        Text(count == null ? 'No steps yet — allow Health Connect' : ((tile?['note'] as String?) ?? ''), style: _small(context)),
      ],
    );
  }
}

class _ScreenCard extends StatelessWidget {
  const _ScreenCard({required this.tile, required this.color});
  final Map<String, dynamic>? tile;
  final Color color;
  @override
  Widget build(BuildContext context) {
    final mins = tile?['minutes'] as num?;
    final note = (tile?['note'] as String?) ?? '';
    return _Metric(
      label: 'Screen time',
      color: color,
      children: [
        Text(mins == null ? '—' : minutes(mins), style: Theme.of(context).textTheme.headlineMedium),
        const SizedBox(height: 4),
        for (final part in note.split(' · ').where((p) => p.isNotEmpty)) Text(part, style: _small(context)),
      ],
    );
  }
}

class _DoomCard extends StatelessWidget {
  const _DoomCard({required this.tile, required this.limit, required this.color});
  final Map<String, dynamic>? tile;
  final num limit;
  final Color color;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final mins = tile?['minutes'] as num?;
    final left = limit - (mins ?? 0);
    return _Metric(
      label: 'Doom-scrolling',
      color: color,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: [
            Text(mins == null ? '—' : minutes(mins), style: t.textTheme.headlineMedium),
            const SizedBox(width: 6),
            Text('of ${minutes(limit)}', style: _small(context)),
          ],
        ),
        const SizedBox(height: 8),
        _Bar(value: mins == null || limit == 0 ? 0 : mins / limit, color: color),
        const SizedBox(height: 6),
        if (mins != null)
          left >= 0
              ? Text('${minutes(left)} left', style: _small(context))
              : Text('${minutes(-left)} over', style: _small(context)?.copyWith(color: t.colorScheme.error)),
      ],
    );
  }
}

class _HabitsPlaceholder extends StatelessWidget {
  const _HabitsPlaceholder();
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Card.outlined(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Habits', style: t.textTheme.titleMedium),
            const SizedBox(height: 4),
            Text('Water, plants, reading and workouts arrive here in the next update.', style: _small(context)),
          ],
        ),
      ),
    );
  }
}
