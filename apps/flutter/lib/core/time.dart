/// [t] as the local wall clock with its offset, to the second: `2026-12-02T14:03:00+03:00`. Never `Z`: the dashboard's
/// presence ingest wants an offset (build 2's hand-off).
String isoWithOffset(DateTime t) {
  final local = t.toLocal();
  return formatWithOffset(local, local.timeZoneOffset);
}

/// [wall] (read as a wall clock, its own zone ignored) followed by [offset]: for [isoWithOffset] and its tests.
String formatWithOffset(DateTime wall, Duration offset) {
  String two(int n) => n.toString().padLeft(2, '0');
  final sign = offset.isNegative ? '-' : '+';
  final off = offset.abs();
  return '${wall.year.toString().padLeft(4, '0')}-${two(wall.month)}-${two(wall.day)}'
      'T${two(wall.hour)}:${two(wall.minute)}:${two(wall.second)}'
      '$sign${two(off.inHours)}:${two(off.inMinutes % 60)}';
}
