import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/deps.dart';
import '../../habits/models.dart';

/// "Which page did you reach in (the book)?" after Stop (or on launch while the timer waits for its page). Save sends
/// the page; Later leaves it waiting, and the app (and the web) ask again next time.
Future<void> showPageSheet(BuildContext context, AppDeps deps, TimerState timer, {bool forResume = false}) => showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _PageSheet(deps: deps, timer: timer, forResume: forResume),
    );

class _PageSheet extends StatefulWidget {
  const _PageSheet({required this.deps, required this.timer, required this.forResume});
  final AppDeps deps;
  final TimerState timer;

  /// Asked before resuming after a long pause: the page ends the paused session and a new one starts.
  final bool forResume;
  @override
  State<_PageSheet> createState() => _PageSheetState();
}

class _PageSheetState extends State<_PageSheet> {
  final _page = TextEditingController();
  String? _error;

  void _save() {
    final p = int.tryParse(_page.text.trim());
    final start = widget.timer.startPage;
    final last = widget.timer.pages;
    setState(() => _error = p == null
        ? 'Which page?'
        : p < start
            ? "It can't be before page $start"
            : last != null && p > last
                ? '${widget.timer.title} has $last pages'
                : null);
    if (_error != null) return;
    final h = widget.deps.habits;
    unawaited(widget.forResume ? h.resumeTimer(endPage: p) : h.stopTimer(endPage: p));
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final timer = widget.timer;
    final minutes = timer.elapsed(widget.deps.now()).inMinutes;
    return Padding(
      padding: EdgeInsets.fromLTRB(24, 0, 24, 24 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Which page did you reach in ${timer.title}?', style: t.textTheme.headlineSmall),
        const SizedBox(height: 8),
        Text('You read for $minutes min, from page ${timer.startPage}.', style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant)),
        const SizedBox(height: 16),
        TextField(
          controller: _page,
          autofocus: true,
          keyboardType: TextInputType.number,
          onSubmitted: (_) => _save(),
          decoration: InputDecoration(labelText: 'Page', border: const OutlineInputBorder(), errorText: _error),
        ),
        const SizedBox(height: 12),
        Row(mainAxisAlignment: MainAxisAlignment.end, children: [
          TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(widget.forResume ? 'Cancel' : 'Later')),
          const SizedBox(width: 8),
          FilledButton(onPressed: _save, child: const Text('Save')),
        ]),
      ]),
    );
  }
}
