import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';

import '../../app/data_colors.dart';
import '../../app/deps.dart';
import '../../app/format.dart';
import '../../core/api.dart';
import '../../core/config.dart';
import '../../habits/models.dart';
import '../../sync/sync_runner.dart';
import '../habits/habit_row.dart';
import 'resign_banner.dart';
import 'wide_column.dart';
import '../../mac/day_extras.dart';
import '../status/status_screen.dart';

/// Today: today's habits first (the dashboard's score with the phone's own taps on top, `HabitsRepo`), then a
/// glance at today's data (`/api/today`). Both are cached, so the screen opens instantly and works offline.
/// The width of Today (beside the rail) from which a Mac window gets the second column.
const wideTodayWidth = 760.0;

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.deps, required this.config, this.syncOnOpen = false, this.onOpenHabit, this.onOpenPlants});
  final AppDeps deps;
  final Config config;

  /// Tapping a habit row (its detail) and the plants row (the plant list).
  final void Function(HabitCard habit)? onOpenHabit;
  final VoidCallback? onOpenPlants;

  /// Sync at once (right after setup), not only when the last run is old.
  final bool syncOnOpen;
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  static const cacheKey = 'today.cache';
  Map<String, dynamic>? _today;
  DateTime? _fetchedAt;

  /// The last attempt to reach the dashboard, by the glance or by a habits refresh (whichever came last), found none.
  var _offline = false;

  /// The glance's own last attempt found no dashboard (it is fetched again as soon as a refresh gets through).
  var _glanceOffline = false;

  /// What the habits repo said last time it emitted: a change means it heard from the dashboard (or failed to).
  DateTime? _habitsAt;
  bool? _habitsOffline;
  Future<void>? _glancing;

  /// The glance is fetched again after this long, when a habits refresh brings news (the Mac refreshes every 2
  /// minutes with the window open but not focused, when no resume comes).
  static const glanceEvery = Duration(minutes: 5);

  /// The dashboard answered, but with an error.
  var _loadFailed = false;
  SyncReport? _report;
  HabitsToday? _habits;
  var _waiting = 0;
  StreamSubscription<HabitsToday?>? _habitsSub;
  StreamSubscription<DayExtras?>? _extrasSub;

  /// The iPhone app's signature end (free Apple account: 7 days), for the re-sign banner.
  DateTime? _expires;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _habitsSub = widget.deps.habits.view().listen((v) async {
      final waiting = await widget.deps.habits.outbox.pending();
      if (!mounted) return;
      final h = widget.deps.habits;
      // A tap re-emits the same state; only a refresh (an answer, or none) says something about the dashboard.
      final news = h.fetchedAt != _habitsAt || h.offline != _habitsOffline;
      setState(() {
        _habits = v;
        _waiting = waiting;
        if (news) {
          _habitsAt = h.fetchedAt;
          _habitsOffline = h.offline;
          _offline = h.offline;
        }
      });
      if (news && !h.offline && _glanceStale()) unawaited(_refreshGlance());
    });
    // The Mac syncs on its own every hour (MacRuntime), which refreshes the extras: the chip follows it.
    _extrasSub = widget.deps.dayExtras?.view().skip(1).listen((_) async {
      final r = await widget.deps.sync.lastReport();
      if (mounted) setState(() => _report = r);
    });
    unawaited(_start());
    if (widget.deps.platform.isIos) unawaited(_loadExpiry());
  }

  Future<void> _loadExpiry() async {
    final sec = await widget.deps.health.appExpiresAt().catchError((_) => null);
    if (!mounted || sec == null) return;
    setState(() => _expires = DateTime.fromMillisecondsSinceEpoch(sec * 1000));
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_habitsSub?.cancel());
    unawaited(_extrasSub?.cancel());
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
    unawaited(widget.deps.habits.refresh().catchError((_) => null));
    unawaited(widget.deps.dayExtras?.refresh().catchError((_) => null));
    await _refreshGlance();
  }

  /// The glance is old, from another day, or its last try found no dashboard.
  bool _glanceStale() {
    final at = _fetchedAt, n = widget.deps.now();
    if (_glanceOffline || at == null) return true;
    return n.difference(at) >= glanceEvery || at.year != n.year || at.month != n.month || at.day != n.day;
  }

  /// `/api/today`, one at a time.
  Future<void> _refreshGlance() => _glancing ??= _fetchGlance().whenComplete(() => _glancing = null);

  Future<void> _fetchGlance() async {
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
        _glanceOffline = false;
        _loadFailed = false;
      });
    } on ApiUnreachable {
      if (mounted) {
        setState(() {
          _offline = true;
          _glanceOffline = true;
        });
      }
    } on ApiException {
      if (mounted) {
        setState(() {
          _offline = false;
          _glanceOffline = false;
          _loadFailed = true;
        });
      }
    }
  }

  /// The last time anything came from the dashboard: the glance or today's habits.
  DateTime? get _updatedAt {
    final a = _fetchedAt, b = widget.deps.habits.fetchedAt;
    if (a == null || b == null) return a ?? b;
    return a.isAfter(b) ? a : b;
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

  Future<void> _addGlass() async {
    await widget.deps.habits.addGlass();
    final text = (await widget.deps.habits.current())?.byKey('water')?.progressText ?? '';
    if (!mounted) return;
    final messenger = ScaffoldMessenger.of(context)..hideCurrentSnackBar();
    messenger.showSnackBar(SnackBar(
      content: Text('Glass added · ${text.replaceFirst(RegExp(r' glass(es)?$'), '')}'),
      duration: const Duration(seconds: 4),
      // With an action Material keeps a snackbar up until it's tapped; this one goes after 4 seconds.
      persist: false,
      action: SnackBarAction(label: 'Undo', onPressed: () => unawaited(widget.deps.habits.undoGlass())),
    ));
  }

  Future<void> _undoGlass() async {
    final done = await widget.deps.habits.undoGlass();
    if (!mounted || !done) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(const SnackBar(content: Text('Took a glass off')));
  }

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
    final offline = _offline;
    final updated = _updatedAt;
    // The Mac has no collectors: its sync is today's habits and data, refreshed every 2 minutes between the hourly
    // syncs, so the chip says the newest of them (a phone's chip stays the last full sync, its uploads).
    final h = widget.deps.habits;
    final (DateTime, String?)? synced = widget.deps.platform.isMac && h.via != null && h.fetchedAt != null && (_report == null || h.fetchedAt!.isAfter(_report!.at))
        ? (h.fetchedAt!, h.via.toString())
        : _report == null
        ? null
        : (_report!.at, _report!.via);
    final (IconData chipIcon, Color chipColor, String chipText) = offline
        ? (
            Icons.cloud_off,
            scheme.error,
            _waiting > 0 ? 'Offline · $_waiting waiting to send' : updated == null ? 'Offline' : 'Offline · updated ${clock(updated)}',
          )
        : _loadFailed
        ? (Icons.error_outline, scheme.error, "Couldn't load today")
        : problem != null
        ? (Icons.error_outline, scheme.error, '${problem.label} needs attention')
        : synced != null
        ? (Icons.cloud_done_outlined, colors.good, 'Synced ${clock(synced.$1)} · via ${viaName(synced.$2)}')
        : (Icons.cloud_queue, scheme.onSurfaceVariant, updated == null ? 'Not synced yet' : 'Updated ${clock(updated)}');

    final steps = _tile('steps');
    final screen = _tile('screen');
    final doom = _tile('doom');
    final limit = ((_today?['screen'] as Map?)?['doom'] as Map?)?['limitMin'] as num? ?? 60;

    final habits = _habits;
    final Widget column = RefreshIndicator(
          onRefresh: _sync,
          child: SingleChildScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 20, 16, 24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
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
                if (resignText(_expires, now, widget.deps.platform) != null) ...[
                  ResignBanner(expiresAt: _expires, now: now, platform: widget.deps.platform),
                  const SizedBox(height: 12),
                ],
                if (habits != null && habits.habits.isNotEmpty)
                  Card.filled(
                    margin: EdgeInsets.zero,
                    color: scheme.surfaceContainerLow,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                    clipBehavior: Clip.antiAlias,
                    child: Column(children: [
                      for (final (i, h) in habits.habits.indexed) ...[
                        if (i > 0) Divider(height: 1, color: scheme.outlineVariant.withValues(alpha: 0.55)),
                        HabitRow(
                          habit: h,
                          plants: habits.plants,
                          onTap: widget.onOpenHabit == null ? null : () => widget.onOpenHabit!(h),
                          onAdd: () => unawaited(_addGlass()),
                          onUndo: () => unawaited(_undoGlass()),
                          onWaterAll: () => unawaited(widget.deps.habits.waterPlants()),
                          onTick: () => unawaited(widget.deps.habits.tick(h.id)),
                          onUntick: () => unawaited(widget.deps.habits.untick(h.id)),
                        ),
                      ],
                    ]),
                  )
                else
                  const _HabitsPlaceholder(),
                Padding(
                  padding: const EdgeInsets.fromLTRB(4, 20, 4, 8),
                  child: Text('At a glance', style: t.textTheme.titleSmall?.copyWith(color: scheme.onSurfaceVariant)),
                ),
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
              ],
            ),
          ),
        );
    final extras = widget.deps.dayExtras;
    return Scaffold(
      body: SafeArea(
        child: LayoutBuilder(builder: (context, box) {
          // A wide Mac window: the phone's Today on the left, a little more of the day on the right.
          if (!widget.deps.platform.isMac || box.maxWidth < wideTodayWidth) return column;
          return Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            SizedBox(width: 400, child: column),
            VerticalDivider(width: 1, thickness: 1, color: scheme.outlineVariant.withValues(alpha: .5)),
            Expanded(
              child: StreamBuilder<DayExtras?>(
                stream: extras?.view(),
                builder: (context, snap) => WideColumn(
                  extras: snap.data,
                  onOpen: (path) => widget.deps.openWeb?.call(widget.config.urls.first.replace(path: path)),
                ),
              ),
            ),
          ]);
        }),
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
            Text('Your habits show here once the phone has reached the dashboard.', style: _small(context)),
          ],
        ),
      ),
    );
  }
}
