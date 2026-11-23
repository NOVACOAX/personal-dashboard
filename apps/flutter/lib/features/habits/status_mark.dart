import 'package:flutter/material.dart';

import '../../habits/models.dart';

/// A day's status as a dot or square: met = the habit's colour, missed = an outline, not due = grey, today still
/// open = half.
class StatusMark extends StatelessWidget {
  const StatusMark({super.key, required this.status, required this.color, this.size = 10, this.radius, this.future = false});
  final DayStatus status;
  final Color color;
  final double size;
  final double? radius;

  /// A day still to come this week.
  final bool future;

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final r = BorderRadius.circular(radius ?? size / 2);
    if (future) {
      return Container(width: size, height: size, decoration: BoxDecoration(borderRadius: r, border: Border.all(color: s.outlineVariant)));
    }
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        borderRadius: r,
        color: switch (status) {
          DayStatus.met => color,
          DayStatus.notDue => s.surfaceContainerHighest,
          _ => null,
        },
        gradient: status == DayStatus.open ? LinearGradient(colors: [color, color, s.surfaceContainerHighest, s.surfaceContainerHighest], stops: const [0, .5, .5, 1]) : null,
        border: status == DayStatus.missed ? Border.all(color: s.outline, width: 1.5) : null,
      ),
    );
  }
}
