import 'dart:async';

import 'package:flutter/material.dart';

import '../../app/data_colors.dart';
import '../../app/deps.dart';
import '../../habits/describe.dart';
import '../../habits/look.dart';
import '../../habits/models.dart';
import '../../habits/overlay.dart';
import '../../habits/texts.dart';

/// Plants: each with how often it needs water, when it last had it and when it's next due. "Water all" waters the
/// ones that are due, "Watered" one; tap a plant to rename it, change its days or delete it.
class PlantsScreen extends StatelessWidget {
  const PlantsScreen({super.key, required this.deps});
  final AppDeps deps;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<HabitsToday?>(
      stream: deps.habits.view(),
      builder: (context, snap) {
        final v = snap.data;
        final plants = v?.plants ?? const <PlantRow>[];
        final due = plants.where((p) => p.dueInDays <= 0).length;
        return Scaffold(
          appBar: AppBar(title: const Text('Plants')),
          floatingActionButton: FloatingActionButton.extended(
            heroTag: 'add-plant',
            onPressed: () => showPlantSheet(context, deps),
            icon: const Icon(Icons.add),
            label: const Text('Add plant'),
          ),
          body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 96), children: [
            if (plants.isNotEmpty)
              FilledButton.icon(
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)),
                onPressed: () => unawaited(deps.habits.waterPlants()),
                icon: const Icon(Icons.water_drop),
                label: Text(due > 0 ? 'Water all ($due due)' : 'Water all'),
              )
            else
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 24),
                child: Text('No plants yet. Add one, and it is due the day you add it.', style: Theme.of(context).textTheme.bodyLarge),
              ),
            const SizedBox(height: 12),
            if (plants.isNotEmpty)
              Card.filled(
                margin: EdgeInsets.zero,
                color: Theme.of(context).colorScheme.surfaceContainerLow,
                clipBehavior: Clip.antiAlias,
                child: Column(children: [
                  for (final (i, p) in plants.indexed) ...[
                    if (i > 0) const Divider(height: 1),
                    _PlantLine(plant: p, today: v!.date, deps: deps),
                  ],
                ]),
              ),
          ]),
        );
      },
    );
  }
}

/// "Watered Thu" within the week, else "watered 12 Nov"; "Not watered yet".
String wateredText(String? last, String today) {
  if (last == null) return 'Not watered yet';
  final ago = daysBetween(last, today);
  if (ago == 0) return 'watered today';
  if (ago == 1) return 'watered yesterday';
  if (ago < 7) return 'watered ${dayLabel(last).substring(0, 3)}';
  return 'watered ${dayLabel(last).substring(4)}';
}

String dueText(int dueInDays) => switch (dueInDays) {
      0 => 'Due today',
      1 => 'Tomorrow',
      < 0 => '${plural(-dueInDays, 'day')} late',
      _ => 'In ${plural(dueInDays, 'day')}',
    };

class _PlantLine extends StatelessWidget {
  const _PlantLine({required this.plant, required this.today, required this.deps});
  final PlantRow plant;
  final String today;
  final AppDeps deps;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    final color = context.dataColors.plant;
    final late = plant.dueInDays < 0;
    final due = plant.dueInDays <= 0;
    final pill = (late ? s.errorContainer : due ? s.surfaceContainerHighest : context.dataColors.good.withValues(alpha: .16), late ? s.onErrorContainer : due ? s.onSurface : context.dataColors.good);
    return InkWell(
      onTap: plant.id < 0 ? null : () => showPlantSheet(context, deps, plant: plant),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 12, 10),
        child: Row(children: [
          CircleAvatar(radius: 20, backgroundColor: color.withValues(alpha: .16), child: Icon(habitIcon('potted_plant'), color: color, size: 20)),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(plant.name, style: t.textTheme.bodyLarge),
              Text('Every ${plural(plant.everyDays, 'day')} · ${wateredText(plant.lastWatered, today)}', style: t.textTheme.bodyMedium?.copyWith(color: s.onSurfaceVariant)),
              const SizedBox(height: 4),
              Row(children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                  decoration: BoxDecoration(color: pill.$1, borderRadius: BorderRadius.circular(8)),
                  child: Text(dueText(plant.dueInDays), style: t.textTheme.labelMedium?.copyWith(color: pill.$2)),
                ),
                if (plant.pending) ...[
                  const SizedBox(width: 8),
                  Icon(Icons.cloud_upload_outlined, size: 16, color: s.onSurfaceVariant),
                ],
              ]),
            ]),
          ),
          if (due && plant.id > 0)
            FilledButton.tonal(onPressed: () => unawaited(deps.habits.waterPlants([plant.id])), child: const Text('Watered'))
          else if (plant.lastWatered == today)
            CircleAvatar(radius: 20, backgroundColor: color, child: Icon(Icons.check, color: s.surface)),
        ]),
      ),
    );
  }
}

/// Add a plant, or rename one, change its days or delete it.
Future<void> showPlantSheet(BuildContext context, AppDeps deps, {PlantRow? plant}) => showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _PlantSheet(deps: deps, plant: plant),
    );

class _PlantSheet extends StatefulWidget {
  const _PlantSheet({required this.deps, this.plant});
  final AppDeps deps;
  final PlantRow? plant;
  @override
  State<_PlantSheet> createState() => _PlantSheetState();
}

class _PlantSheetState extends State<_PlantSheet> {
  late final _name = TextEditingController(text: widget.plant?.name ?? '');
  late final _days = TextEditingController(text: widget.plant == null ? '' : '${widget.plant!.everyDays}');
  String? _nameError, _daysError;

  void _save() {
    final name = _name.text.trim();
    final days = int.tryParse(_days.text.trim());
    setState(() {
      _nameError = name.isEmpty ? 'Give it a name' : null;
      _daysError = days == null || days < 1 || days > 365 ? 'From 1 to 365 days' : null;
    });
    if (_nameError != null || _daysError != null) return;
    final p = widget.plant;
    unawaited(p == null ? widget.deps.habits.addPlant(name, days!) : widget.deps.habits.editPlant(p.id, name: name, everyDays: days));
    Navigator.of(context).pop();
  }

  Future<void> _delete() async {
    final p = widget.plant!;
    final yes = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Delete ${p.name}?'),
        content: const Text('It leaves the list. Its waterings stay on the dashboard.'),
        actions: [
          TextButton(onPressed: () => Navigator.of(c).pop(false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.of(c).pop(true), child: const Text('Delete')),
        ],
      ),
    );
    if (yes != true) return;
    unawaited(widget.deps.habits.deletePlant(p.id));
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final n = int.tryParse(_days.text.trim());
    final adding = widget.plant == null;
    return Padding(
      padding: EdgeInsets.fromLTRB(24, 0, 24, 24 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(adding ? 'Add plant' : 'Edit plant', style: t.textTheme.headlineSmall),
        const SizedBox(height: 16),
        TextField(controller: _name, autofocus: adding, textCapitalization: TextCapitalization.sentences, decoration: InputDecoration(labelText: 'Name', border: const OutlineInputBorder(), errorText: _nameError)),
        const SizedBox(height: 16),
        TextField(
          controller: _days,
          keyboardType: TextInputType.number,
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(labelText: 'Water every', suffixText: 'days', border: const OutlineInputBorder(), errorText: _daysError),
        ),
        if (adding) ...[
          const SizedBox(height: 12),
          Text(
            "It's due today, then every ${n == null ? 'few days' : plural(n, 'day')} after you water it.",
            style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant),
          ),
        ],
        const SizedBox(height: 12),
        Row(children: [
          if (!adding) TextButton(onPressed: _delete, style: TextButton.styleFrom(foregroundColor: t.colorScheme.error), child: const Text('Delete')),
          const Spacer(),
          TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
          const SizedBox(width: 8),
          FilledButton(onPressed: _save, child: Text(adding ? 'Add' : 'Save')),
        ]),
      ]),
    );
  }
}
