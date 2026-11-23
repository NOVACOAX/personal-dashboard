import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/deps.dart';
import '../../habits/look.dart';
import '../../habits/models.dart';

/// New or edit own habit, as a full-screen dialog: name, icon, and how often (every day, on chosen weekdays, or N
/// times a week). Editing offers Delete behind a confirm; built-in habits never come here. Pops `true` once deleted.
class HabitEditorScreen extends StatefulWidget {
  const HabitEditorScreen({super.key, required this.deps, this.habit});
  final AppDeps deps;
  final HabitCard? habit;
  @override
  State<HabitEditorScreen> createState() => _HabitEditorScreenState();
}

enum _Repeat { daily, weekdays, perWeek }

class _HabitEditorScreenState extends State<HabitEditorScreen> {
  late final _name = TextEditingController(text: widget.habit?.name ?? '');
  late String _icon = widget.habit?.icon ?? ownHabitIcons.first;
  late _Repeat _repeat = switch (widget.habit?.schedule['type']) {
    'weekdays' => _Repeat.weekdays,
    'perWeek' => _Repeat.perWeek,
    _ => _Repeat.daily,
  };
  late final Set<int> _days = {for (final d in (widget.habit?.schedule['days'] as List?) ?? const []) (d as num).toInt()};
  late int _n = (widget.habit?.schedule['n'] as num?)?.toInt() ?? 3;
  String? _nameError;
  String? _daysError;

  static const _dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  Map<String, dynamic> get _schedule => switch (_repeat) {
        _Repeat.daily => {'type': 'daily'},
        _Repeat.weekdays => {'type': 'weekdays', 'days': (_days.toList()..sort())},
        _Repeat.perWeek => {'type': 'perWeek', 'n': _n},
      };

  Future<void> _save() async {
    final name = _name.text.trim();
    setState(() {
      _nameError = name.isEmpty ? 'Give it a name' : name.length > 60 ? 'At most 60 letters' : null;
      _daysError = _repeat == _Repeat.weekdays && _days.isEmpty ? 'Pick at least one day' : null;
    });
    if (_nameError != null || _daysError != null) return;
    final h = widget.habit;
    if (h == null) {
      unawaited(widget.deps.habits.createHabit(name: name, icon: _icon, schedule: _schedule));
    } else {
      unawaited(widget.deps.habits.updateHabit(h.id, name: name, icon: _icon, schedule: _schedule));
    }
    if (mounted) Navigator.of(context).pop(false);
  }

  Future<void> _delete() async {
    final h = widget.habit!;
    final yes = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Delete ${h.name}?'),
        content: const Text('It leaves your habits. Its history stays on the dashboard.'),
        actions: [
          TextButton(onPressed: () => Navigator.of(c).pop(false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.of(c).pop(true), child: const Text('Delete')),
        ],
      ),
    );
    if (yes != true) return;
    unawaited(widget.deps.habits.deleteHabit(h.id));
    if (mounted) Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    Widget option(_Repeat r, String label) => InkWell(
          onTap: () => setState(() => _repeat = r),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Row(children: [
              Radio<_Repeat>(value: r),
              Text(label, style: t.textTheme.bodyLarge),
            ]),
          ),
        );
    return Scaffold(
      appBar: AppBar(
        leading: IconButton(tooltip: 'Close', icon: const Icon(Icons.close), onPressed: () => Navigator.of(context).pop(false)),
        title: Text(widget.habit == null ? 'New habit' : 'Edit habit'),
        actions: [TextButton(onPressed: _save, child: const Text('Save'))],
      ),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
        TextField(
          controller: _name,
          textCapitalization: TextCapitalization.sentences,
          decoration: InputDecoration(labelText: 'Name', border: const OutlineInputBorder(), errorText: _nameError),
        ),
        const SizedBox(height: 20),
        Text('Icon', style: t.textTheme.labelLarge),
        const SizedBox(height: 8),
        GridView.count(
          crossAxisCount: 6,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 8,
          crossAxisSpacing: 8,
          children: [
            for (final i in ownHabitIcons)
              Semantics(
                selected: i == _icon,
                child: InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: () => setState(() => _icon = i),
                  child: Ink(
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(12),
                      color: i == _icon ? s.secondaryContainer : null,
                      border: i == _icon ? Border.all(color: s.primary, width: 2) : null,
                    ),
                    child: Icon(habitIcon(i), color: i == _icon ? s.onSecondaryContainer : s.onSurfaceVariant),
                  ),
                ),
              ),
          ],
        ),
        const SizedBox(height: 20),
        Text('Repeat', style: t.textTheme.labelLarge),
        RadioGroup<_Repeat>(
          groupValue: _repeat,
          onChanged: (r) => setState(() => _repeat = r ?? _repeat),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            option(_Repeat.daily, 'Every day'),
            option(_Repeat.weekdays, 'On these days'),
            if (_repeat == _Repeat.weekdays)
              Padding(
                padding: const EdgeInsets.only(left: 48),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Wrap(spacing: 6, runSpacing: 6, children: [
                    for (var d = 1; d <= 7; d++)
                      FilterChip(
                        label: Text(_dayNames[d - 1]),
                        selected: _days.contains(d),
                        onSelected: (on) => setState(() => on ? _days.add(d) : _days.remove(d)),
                      ),
                  ]),
                  if (_daysError != null) Text(_daysError!, style: t.textTheme.bodySmall?.copyWith(color: s.error)),
                ]),
              ),
            option(_Repeat.perWeek, 'Times a week'),
            if (_repeat == _Repeat.perWeek)
              Padding(
                padding: const EdgeInsets.only(left: 48),
                child: Row(children: [
                  IconButton.outlined(tooltip: 'Fewer', onPressed: _n > 1 ? () => setState(() => _n--) : null, icon: const Icon(Icons.remove)),
                  SizedBox(width: 32, child: Text('$_n', textAlign: TextAlign.center, style: t.textTheme.titleMedium)),
                  IconButton.outlined(tooltip: 'More', onPressed: _n < 7 ? () => setState(() => _n++) : null, icon: const Icon(Icons.add)),
                  const SizedBox(width: 8),
                  Text('times a week', style: t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant)),
                ]),
              ),
          ]),
        ),
        if (widget.habit != null) ...[
          const SizedBox(height: 24),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton.icon(
              onPressed: _delete,
              style: OutlinedButton.styleFrom(foregroundColor: s.error, side: BorderSide(color: s.error)),
              icon: const Icon(Icons.delete_outline),
              label: const Text('Delete habit'),
            ),
          ),
        ],
      ]),
    );
  }
}
