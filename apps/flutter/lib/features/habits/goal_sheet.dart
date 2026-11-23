import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/deps.dart';
import '../../habits/models.dart';
import '../../habits/texts.dart';

/// The goal's limits, the same as the dashboard's (`server/habits/manage.ts`).
(int, int) goalLimits(HabitCard h) => h.perWeek
    ? (1, 7)
    : switch (h.kind) {
        'water' => (100, 20000),
        'steps' => (100, 200000),
        'reading' => (1, 1440),
        'doom' => (5, 600),
        _ => (1, 100),
      };

/// Change a habit's goal: a number with its unit; water also its glass size. "Applies from today. Earlier days keep
/// their goal." Doom-scrolling's limit is the web's too.
Future<void> showGoalSheet(BuildContext context, AppDeps deps, HabitCard habit, int glassMl) => showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _GoalSheet(deps: deps, habit: habit, glassMl: glassMl),
    );

class _GoalSheet extends StatefulWidget {
  const _GoalSheet({required this.deps, required this.habit, required this.glassMl});
  final AppDeps deps;
  final HabitCard habit;
  final int glassMl;
  @override
  State<_GoalSheet> createState() => _GoalSheetState();
}

class _GoalSheetState extends State<_GoalSheet> {
  late final _target = TextEditingController(text: '${widget.habit.goal.target.round()}');
  late final _glass = TextEditingController(text: '${widget.glassMl}');
  String? _error;
  String? _glassError;

  HabitCard get h => widget.habit;

  String get _title => switch (h.kind) {
        'water' => 'Water goal',
        'doom' => 'Doom-scrolling limit',
        'steps' => 'Steps goal',
        'reading' => 'Reading goal',
        _ => '${h.name} goal',
      };

  (String, String) get _field => h.perWeek
      ? ('Times a week', 'times')
      : switch (h.kind) {
          'water' => ('Every day', 'ml'),
          'doom' => ('At most, each day', 'min'),
          'steps' => ('Every day', 'steps'),
          'reading' => ('Every day', 'min'),
          _ => ('Times a day', 'times'),
        };

  Future<void> _save() async {
    final (lo, hi) = goalLimits(h);
    final n = int.tryParse(_target.text.trim());
    final g = int.tryParse(_glass.text.trim());
    setState(() {
      _error = n == null || n < lo || n > hi ? 'A whole number from $lo to $hi' : null;
      _glassError = h.kind == 'water' && (g == null || g < 50 || g > 2000) ? 'From 50 to 2000 ml' : null;
    });
    if (_error != null || _glassError != null) return;
    unawaited(widget.deps.habits.setGoal(h.id, n!, glassMl: h.kind == 'water' ? g : null));
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final muted = t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant);
    final (label, unit) = _field;
    final glasses = h.kind == 'water' ? () {
      final n = int.tryParse(_target.text), g = int.tryParse(_glass.text);
      return n == null || g == null || g == 0 ? null : plural((n / g).round(), 'glass', 'glasses');
    }() : null;
    return Padding(
      padding: EdgeInsets.fromLTRB(24, 0, 24, 24 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(_title, style: t.textTheme.headlineSmall),
        const SizedBox(height: 16),
        TextField(
          controller: _target,
          keyboardType: TextInputType.number,
          autofocus: true,
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(labelText: label, suffixText: unit, border: const OutlineInputBorder(), errorText: _error, helperText: glasses),
        ),
        if (h.kind == 'water') ...[
          const SizedBox(height: 16),
          TextField(
            controller: _glass,
            keyboardType: TextInputType.number,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(labelText: 'Glass size', suffixText: 'ml', border: const OutlineInputBorder(), errorText: _glassError),
          ),
        ],
        if (h.kind == 'doom') ...[
          const SizedBox(height: 12),
          Row(children: [
            Icon(Icons.public, size: 18, color: t.colorScheme.onSurfaceVariant),
            const SizedBox(width: 8),
            Expanded(child: Text('Also changes the limit on the web dashboard.', style: muted)),
          ]),
        ],
        const SizedBox(height: 12),
        Text('Applies from today. Earlier days keep their goal.', style: muted),
        const SizedBox(height: 12),
        Row(mainAxisAlignment: MainAxisAlignment.end, children: [
          TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
          const SizedBox(width: 8),
          FilledButton(onPressed: _save, child: const Text('Save')),
        ]),
      ]),
    );
  }
}
