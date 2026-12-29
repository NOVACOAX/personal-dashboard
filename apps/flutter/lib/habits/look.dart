import 'package:flutter/material.dart';

import '../app/data_colors.dart';
import 'models.dart';

/// The Material Symbols names the dashboard stores, as Flutter icons. The editor offers [ownHabitIcons].
const habitIcons = <String, IconData>{
  'water_drop': Icons.water_drop,
  // Flutter's icon font has no potted_plant; yard is the closest.
  'potted_plant': Icons.yard,
  'directions_walk': Icons.directions_walk,
  'menu_book': Icons.menu_book,
  'swipe_vertical': Icons.swipe_vertical,
  'fitness_center': Icons.fitness_center,
  'self_improvement': Icons.self_improvement,
  'edit_note': Icons.edit_note,
  'language': Icons.language,
  'bedtime': Icons.bedtime,
  'medication': Icons.medication,
  'piano': Icons.piano,
  'sports_tennis': Icons.sports_tennis,
  'cleaning_services': Icons.cleaning_services,
  'call': Icons.call,
  'spa': Icons.spa,
  'brush': Icons.brush,
  'star': Icons.star,
};

const ownHabitIcons = ['self_improvement', 'edit_note', 'language', 'bedtime', 'medication', 'piano', 'sports_tennis', 'cleaning_services', 'call', 'spa', 'brush', 'star'];

IconData habitIcon(String name) => habitIcons[name] ?? Icons.check_circle_outline;

/// A habit's data colour (fixed, the web's); own habits use the app's primary colour.
Color habitColor(BuildContext context, HabitCard h) {
  final c = context.dataColors;
  return switch (h.kind) {
    'water' => c.water,
    'plants' => c.plant,
    'steps' => c.steps,
    'reading' => c.read,
    'doom' => c.doom,
    'workouts' => c.workout,
    'journal' => c.journal,
    _ => Theme.of(context).colorScheme.primary,
  };
}

/// How far along today is, 0–1, for the ring (doom: how much of the limit is used).
double habitProgress(HabitCard h, List<PlantRow> plants) {
  if (h.kind == 'plants') return plants.isEmpty ? 0 : plants.where((p) => p.dueInDays > 0).length / plants.length;
  if (h.status == DayStatus.met) return 1;
  final g = h.goal.target;
  return g <= 0 ? 0 : (h.value / g).clamp(0, 1).toDouble();
}
