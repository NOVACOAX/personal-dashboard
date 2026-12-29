import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/data_colors.dart';
import '../../app/deps.dart';
import '../../habits/describe.dart';
import '../../habits/look.dart';
import '../../habits/models.dart';
import '../../habits/overlay.dart';
import 'goal_sheet.dart';
import 'habit_editor_screen.dart';
import 'plants_screen.dart';
import 'status_mark.dart';

/// One habit: today, its goal (and Change goal), current and best streak, and the last 12 weeks as weeks of seven
/// squares or as one line per day. History comes from the dashboard; offline the screen says so.
class HabitDetailScreen extends StatefulWidget {
  const HabitDetailScreen({super.key, required this.deps, required this.habit, this.embedded = false});
  final AppDeps deps;
  final HabitCard habit;

  /// Shown beside the Habits list (a wide Mac window) rather than as its own page: no back button, nothing to pop.
  final bool embedded;

  @override
  State<HabitDetailScreen> createState() => _HabitDetailScreenState();
}

class _HabitDetailScreenState extends State<HabitDetailScreen> {
  late HabitCard _habit = widget.habit;
  var _glassMl = 250;
  List<PlantRow> _plants = const [];
  HabitHistory? _history;
  var _loading = true;
  var _list = false;
  StreamSubscription<HabitsToday?>? _sub;

  @override
  void initState() {
    super.initState();
    _sub = widget.deps.habits.view().listen((v) {
      final h = v?.habits.where((x) => x.id == _habit.id).firstOrNull;
      if (!mounted || v == null) return;
      setState(() {
        _glassMl = v.glassMl;
        _plants = v.plants;
        if (h != null) _habit = h;
      });
    });
    unawaited(_load());
  }

  @override
  void didUpdateWidget(HabitDetailScreen old) {
    super.didUpdateWidget(old);
    if (old.habit.id == widget.habit.id) return;
    _habit = widget.habit;
    _loading = true;
    _history = null;
    unawaited(_load());
  }

  Future<void> _load() async {
    final h = await widget.deps.habits.history(widget.habit.id);
    if (!mounted) return;
    setState(() {
      _history = h;
      _loading = false;
    });
  }

  @override
  void dispose() {
    unawaited(_sub?.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    final h = _habit;
    final color = habitColor(context, h);
    final canChangeGoal = h.kind != 'plants' && h.kind != 'workouts' && h.kind != 'journal';
    final muted = t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant);
    final streak = h.streak;

    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: !widget.embedded,
        title: Text(h.name),
        actions: [
          if (h.isCustom && h.id > 0)
            IconButton(
              tooltip: 'Edit habit',
              icon: const Icon(Icons.edit_outlined),
              onPressed: () async {
                final deleted = await Navigator.of(context).push<bool>(
                  MaterialPageRoute(fullscreenDialog: true, builder: (_) => HabitEditorScreen(deps: widget.deps, habit: h)),
                );
                if (deleted == true && context.mounted && !widget.embedded) Navigator.of(context).pop();
              },
            ),
        ],
      ),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        Card.filled(
          margin: EdgeInsets.zero,
          color: s.surfaceContainerLow,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(children: [
              SizedBox(
                width: 64,
                height: 64,
                child: Stack(alignment: Alignment.center, children: [
                  SizedBox.expand(
                    child: CircularProgressIndicator(value: habitProgress(h, _plants), strokeWidth: 5, color: color, backgroundColor: s.surfaceContainerHighest),
                  ),
                  Icon(habitIcon(h.icon), color: color, size: 28),
                ]),
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(h.progressText, style: t.textTheme.titleLarge),
                  Text(goalLine(h, _glassMl), style: muted),
                ]),
              ),
            ]),
          ),
        ),
        if (canChangeGoal) ...[
          const SizedBox(height: 12),
          Align(
            alignment: Alignment.centerLeft,
            child: FilledButton.tonalIcon(
              onPressed: () => showGoalSheet(context, widget.deps, h, _glassMl),
              icon: const Icon(Icons.flag_outlined),
              label: const Text('Change goal'),
            ),
          ),
        ],
        const SizedBox(height: 12),
        Row(children: [
          Expanded(child: _Stat(label: 'Current streak', value: '${streak.current}', unit: streakUnitText(streak.current, streak.unit))),
          const SizedBox(width: 12),
          Expanded(child: _Stat(label: 'Best', value: '${streak.best}', unit: streakUnitText(streak.best, streak.unit))),
        ]),
        if (h.kind == 'plants') ...[
          const SizedBox(height: 8),
          Text('A day counts when no plant is overdue.', style: muted),
          const SizedBox(height: 8),
          Align(
            alignment: Alignment.centerLeft,
            child: FilledButton.tonalIcon(
              onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => PlantsScreen(deps: widget.deps))),
              icon: const Icon(Icons.yard_outlined),
              label: const Text('Your plants'),
            ),
          ),
        ],
        const SizedBox(height: 16),
        SegmentedButton<bool>(
          segments: const [ButtonSegment(value: false, label: Text('Week')), ButtonSegment(value: true, label: Text('List'))],
          selected: {_list},
          onSelectionChanged: (v) => setState(() => _list = v.first),
        ),
        const SizedBox(height: 12),
        if (_loading)
          const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()))
        else if (_history == null)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 16),
            child: Row(children: [
              Icon(Icons.cloud_off, size: 18, color: s.onSurfaceVariant),
              const SizedBox(width: 8),
              Text('History needs a connection', style: muted),
            ]),
          )
        else if (_list)
          _ListView(habit: h, days: _history!.days, onDay: _showDay)
        else
          _WeekView(days: _history!.days, color: color, onDay: _showDay),
      ]),
    );
  }
}

extension on _HabitDetailScreenState {
  /// What happened on a day: its value against that day's goal and status, then the details ("09:12 · 250 ml").
  void _showDay(HabitDay d) {
    final lines = _history?.details[d.date] ?? const <String>[];
    final t = Theme.of(context);
    unawaited(showDialog<void>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(dayLabel(d.date)),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${dayValueText(_habit, d)} · ${statusWord(d.status)}', style: t.textTheme.bodyLarge),
          const SizedBox(height: 12),
          if (lines.isEmpty)
            Text('Nothing logged that day', style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant))
          else
            for (final l in lines) Padding(padding: const EdgeInsets.symmetric(vertical: 2), child: Text(l, style: t.textTheme.bodyMedium)),
        ]),
        actions: [TextButton(onPressed: () => Navigator.of(c).pop(), child: const Text('Close'))],
      ),
    ));
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.label, required this.value, required this.unit});
  final String label, value, unit;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Card.filled(
      margin: EdgeInsets.zero,
      color: t.colorScheme.surfaceContainerLow,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant)),
          Text.rich(TextSpan(children: [
            TextSpan(text: value, style: t.textTheme.headlineMedium),
            TextSpan(text: ' $unit', style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant)),
          ])),
        ]),
      ),
    );
  }
}

/// Weeks as rows of seven squares (Monday first), newest week on top.
class _WeekView extends StatelessWidget {
  const _WeekView({required this.days, required this.color, required this.onDay});
  final List<HabitDay> days;
  final Color color;
  final void Function(HabitDay day) onDay;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final byDate = {for (final d in days) d.date: d.status};
    final dayOf = {for (final d in days) d.date: d};
    if (days.isEmpty) return const SizedBox();
    final last = days.last.date;
    final weeks = <String>[];
    for (var w = addDays(last, 1 - weekdayOf(last)); w.compareTo(addDays(days.first.date, -6)) > 0; w = addDays(w, -7)) {
      weeks.add(w);
    }
    final label = t.textTheme.labelSmall?.copyWith(color: t.colorScheme.onSurfaceVariant);
    return Column(children: [
      Row(children: [
        const SizedBox(width: 56),
        for (final l in ['M', 'T', 'W', 'T', 'F', 'S', 'S']) Expanded(child: Text(l, textAlign: TextAlign.center, style: label)),
      ]),
      for (final w in weeks)
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Row(children: [
            SizedBox(width: 56, child: Text(_short(w), style: label)),
            for (var i = 0; i < 7; i++)
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 3),
                  child: AspectRatio(
                    aspectRatio: 1,
                    child: LayoutBuilder(
                      builder: (_, c) {
                        final d = addDays(w, i);
                        final st = byDate[d];
                        final mark = StatusMark(status: st ?? DayStatus.notDue, color: color, size: c.maxWidth, radius: 8, future: st == null && d.compareTo(last) > 0);
                        final day = dayOf[d];
                        if (day == null) return mark;
                        return Semantics(
                          button: true,
                          label: '${dayLabel(d)}, ${statusWord(day.status)}',
                          child: InkWell(key: ValueKey('day-$d'), borderRadius: BorderRadius.circular(8), onTap: () => onDay(day), child: mark),
                        );
                      },
                    ),
                  ),
                ),
              ),
          ]),
        ),
      const SizedBox(height: 12),
      Wrap(spacing: 14, children: [
        for (final (st, word) in [(DayStatus.met, 'Met'), (DayStatus.missed, 'Missed'), (DayStatus.notDue, 'Not due'), (DayStatus.open, 'Today')])
          Row(mainAxisSize: MainAxisSize.min, children: [StatusMark(status: st, color: color, radius: 3), const SizedBox(width: 6), Text(word, style: label)]),
      ]),
    ]);
  }

  static String _short(String ymd) => dayLabel(ymd).substring(4);
}

/// One line per day, newest first: date, value against that day's goal, status.
class _ListView extends StatelessWidget {
  const _ListView({required this.habit, required this.days, required this.onDay});
  final HabitCard habit;
  final List<HabitDay> days;
  final void Function(HabitDay day) onDay;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    return Card.filled(
      margin: EdgeInsets.zero,
      color: s.surfaceContainerLow,
      child: Column(children: [
        for (final (i, d) in days.reversed.indexed) ...[
          if (i > 0) Divider(height: 1, color: s.outlineVariant.withValues(alpha: .55)),
          InkWell(
            onTap: () => onDay(d),
            child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Row(children: [
              SizedBox(width: 96, child: Text(dayLabel(d.date), style: t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant))),
              Expanded(child: Text(dayValueText(habit, d), style: t.textTheme.bodyMedium)),
              _Pill(status: d.status),
            ]),
          ),
          ),
        ],
      ]),
    );
  }
}

class _Pill extends StatelessWidget {
  const _Pill({required this.status});
  final DayStatus status;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final (Color? bg, Color fg, BorderSide? side) = switch (status) {
      DayStatus.met => (context.dataColors.good.withValues(alpha: .16), context.dataColors.good, null),
      DayStatus.missed => (null, s.onSurfaceVariant, BorderSide(color: s.outline)),
      DayStatus.open => (s.surfaceContainerHighest, s.onSurface, null),
      DayStatus.notDue => (null, s.onSurfaceVariant, null),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(8), border: side == null ? null : Border.fromBorderSide(side)),
      child: Text(statusWord(status), style: Theme.of(context).textTheme.labelMedium?.copyWith(color: fg)),
    );
  }
}
