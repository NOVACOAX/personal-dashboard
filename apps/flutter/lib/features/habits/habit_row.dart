import 'package:flutter/material.dart';

import '../../app/data_colors.dart';
import '../../habits/look.dart';
import '../../habits/models.dart';

/// One habit for today: its ring or icon in the habit's colour, name and streak, progress line, "waiting to send"
/// while the phone has taps the dashboard hasn't confirmed, and the quick action where there is one.
class HabitRow extends StatelessWidget {
  const HabitRow({super.key, required this.habit, required this.plants, this.onTap, this.onAdd, this.onUndo, this.onWaterAll, this.onTick, this.onUntick});
  final HabitCard habit;
  final List<PlantRow> plants;
  final VoidCallback? onTap, onAdd, onUndo, onWaterAll, onTick, onUntick;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final color = habitColor(context, habit);
    final muted = t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant);
    final done = habit.status == DayStatus.met;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 12, 10),
        child: Row(children: [
          _Lead(habit: habit, color: color, progress: habitProgress(habit, plants)),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Flexible(child: Text(habit.name, style: t.textTheme.bodyLarge, overflow: TextOverflow.ellipsis)),
                if (habit.streak.current > 0) ...[
                  const SizedBox(width: 8),
                  Icon(Icons.local_fire_department, size: 15, color: context.dataColors.workout),
                  Text('${habit.streak.current}', style: t.textTheme.labelMedium?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                ],
              ]),
              Text(
                habit.progressText,
                style: habit.isCustom && done ? muted?.copyWith(color: context.dataColors.good, fontWeight: FontWeight.w500) : muted,
              ),
              if (habit.pending)
                Row(children: [
                  Icon(Icons.cloud_upload_outlined, size: 16, color: t.colorScheme.onSurfaceVariant),
                  const SizedBox(width: 4),
                  Text('Waiting to send', style: t.textTheme.labelSmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                ]),
            ]),
          ),
          ..._action(context, color, done),
        ]),
      ),
    );
  }

  List<Widget> _action(BuildContext context, Color color, bool done) {
    switch (habit.kind) {
      case 'water':
        return [
          GestureDetector(
            onLongPress: onUndo,
            child: FilledButton.tonal(onPressed: onAdd, style: _compact, child: const Text('+1')),
          ),
        ];
      case 'plants':
        if (plants.isEmpty) return const [];
        return [FilledButton.tonalIcon(onPressed: onWaterAll, icon: const Icon(Icons.water_drop, size: 18), label: const Text('Water all'), style: _compact)];
      case 'custom':
        if (habit.id < 0) return const [];
        final ticked = habit.todayLogIds.isNotEmpty;
        return [
          IconButton(
            tooltip: ticked ? 'Mark ${habit.name} not done' : 'Mark ${habit.name} done',
            onPressed: ticked ? onUntick : onTick,
            style: IconButton.styleFrom(
              backgroundColor: ticked ? color : null,
              foregroundColor: ticked ? Theme.of(context).colorScheme.surface : Colors.transparent,
              side: ticked ? null : BorderSide(color: Theme.of(context).colorScheme.outline, width: 2),
            ),
            icon: const Icon(Icons.check),
          ),
        ];
      default:
        return const [];
    }
  }

  static final _compact = FilledButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 16), visualDensity: VisualDensity.compact);
}

class _Lead extends StatelessWidget {
  const _Lead({required this.habit, required this.color, required this.progress});
  final HabitCard habit;
  final Color color;
  final double progress;

  @override
  Widget build(BuildContext context) {
    final icon = Icon(habitIcon(habit.icon), size: 20, color: color);
    if (habit.isCustom || habit.kind == 'workouts') {
      return CircleAvatar(radius: 20, backgroundColor: color.withValues(alpha: 0.16), child: icon);
    }
    return SizedBox(
      width: 44,
      height: 44,
      child: Stack(alignment: Alignment.center, children: [
        CircularProgressIndicator(
          value: progress,
          strokeWidth: 4,
          color: color,
          backgroundColor: Theme.of(context).colorScheme.surfaceContainerHighest,
        ),
        icon,
      ]),
    );
  }
}
