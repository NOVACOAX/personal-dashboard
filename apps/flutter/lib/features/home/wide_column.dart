import 'package:flutter/material.dart';

import '../../app/data_colors.dart';
import '../../app/format.dart';
import '../../mac/day_extras.dart';

/// The Mac's second column on Today (approved build 4 mockup (a)): the web Today's six tiles, today's top apps across
/// devices, the day as a strip, coding by project and reading. Each heading opens that page on the web ([onOpen]
/// gets its path). It shows the last answer with its time; with none yet, it says it's waiting.
class WideColumn extends StatelessWidget {
  const WideColumn({super.key, required this.extras, this.onOpen});
  final DayExtras? extras;
  final ValueChanged<String>? onOpen;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    final x = extras;
    if (x == null) {
      return Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.cloud_queue, color: s.onSurfaceVariant),
          const SizedBox(height: 8),
          Text('Waiting for the dashboard', style: t.textTheme.titleSmall?.copyWith(color: s.onSurfaceVariant)),
        ]),
      );
    }
    final c = context.dataColors;
    return ListView(padding: const EdgeInsets.fromLTRB(20, 16, 20, 20), children: [
      _Head(
        title: 'The day so far',
        extra: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.schedule, size: 14, color: s.onSurfaceVariant),
          const SizedBox(width: 4),
          Text('Updated ${clock(x.fetchedAt)}', style: t.textTheme.bodySmall?.copyWith(color: s.onSurfaceVariant)),
        ]),
        onTap: () => onOpen?.call('/'),
      ),
      const SizedBox(height: 8),
      _Tiles(x: x),
      const SizedBox(height: 14),
      _Head(title: 'Screen time today', onTap: () => onOpen?.call('/screen-time')),
      const SizedBox(height: 6),
      _Apps(x: x),
      const SizedBox(height: 14),
      _Head(title: 'The day', onTap: () => onOpen?.call('/timeline')),
      const SizedBox(height: 6),
      _Box(child: DayStrip(pieces: x.strip, now: x.fetchedAt)),
      const SizedBox(height: 14),
      IntrinsicHeight(
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Expanded(
            flex: 1,
            child: _Box(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                _Head(title: 'Coding today', icon: Icons.code, color: c.coding, onTap: () => onOpen?.call('/coding')),
                const SizedBox(height: 6),
                if (x.coding.isEmpty) Text('No coding yet', style: t.textTheme.bodySmall?.copyWith(color: s.onSurfaceVariant)),
                for (final p in x.coding.take(4)) _Bar(label: p.name, value: p.minutes, max: x.coding.first.minutes, color: c.coding),
              ]),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            flex: 1,
            child: _Box(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                _Head(title: 'Reading today', icon: Icons.menu_book, color: c.read, onTap: () => onOpen?.call('/reading')),
                const SizedBox(height: 6),
                Text('${x.readingMinutes} min', style: t.textTheme.titleLarge),
                Text(
                  _sessions(x.strip.where((p) => p.lane == 'reading').length),
                  style: t.textTheme.bodySmall?.copyWith(color: s.onSurfaceVariant),
                ),
              ]),
            ),
          ),
        ]),
      ),
    ]);
  }

  static String _sessions(int n) => n == 0 ? 'No sessions yet' : n == 1 ? '1 session' : '$n sessions';
}

class _Head extends StatelessWidget {
  const _Head({required this.title, this.extra, this.onTap, this.icon, this.color});
  final String title;
  final Widget? extra;
  final VoidCallback? onTap;
  final IconData? icon;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(6),
      child: Row(children: [
        if (icon != null) ...[Icon(icon, size: 18, color: color), const SizedBox(width: 6)],
        Expanded(
          child: Row(children: [
            Flexible(child: Text(title, style: t.textTheme.titleSmall, overflow: TextOverflow.ellipsis)),
            if (extra != null) ...[const SizedBox(width: 10), extra!],
          ]),
        ),
        const SizedBox(width: 6),
        Text('Open ↗', style: t.textTheme.labelSmall?.copyWith(color: t.colorScheme.primary)),
      ]),
    );
  }
}

class _Box extends StatelessWidget {
  const _Box({required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
        decoration: BoxDecoration(color: Theme.of(context).colorScheme.surfaceContainerLow, borderRadius: BorderRadius.circular(12)),
        child: child,
      );
}

class _Tiles extends StatelessWidget {
  const _Tiles({required this.x});
  final DayExtras x;

  static const _labels = {
    'coding': 'Coding',
    'music': 'Music',
    'steps': 'Steps',
    'screen': 'Screen time',
    'doom': 'Doom-scrolling',
    'watching': 'Watching',
  };

  @override
  Widget build(BuildContext context) {
    final c = context.dataColors;
    final colors = {'coding': c.coding, 'music': c.music, 'steps': c.steps, 'screen': c.screen, 'doom': c.doom, 'watching': c.watch};
    // The mockup's order: the three "more is good" first row, then screen, doom, watching.
    final order = ['coding', 'music', 'steps', 'screen', 'doom', 'watching'];
    final tiles = [for (final k in order) x.tile(k)].whereType<TileView>().toList();
    return LayoutBuilder(builder: (context, box) {
      final w = (box.maxWidth - 20) / 3;
      return Wrap(spacing: 10, runSpacing: 10, children: [
        for (final tile in tiles) SizedBox(width: w, child: _Tile(tile: tile, label: _labels[tile.key] ?? tile.key, color: colors[tile.key]!)),
      ]);
    });
  }
}

class _Tile extends StatelessWidget {
  const _Tile({required this.tile, required this.label, required this.color});
  final TileView tile;
  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    final c = context.dataColors;
    final isCount = tile.key == 'steps';
    final value = isCount ? tile.count : tile.minutes;
    String show(num? v) => v == null ? '—' : (isCount ? grouped(v) : minutes(v));
    final avg = tile.avg30;
    final up = value != null && avg != null && value > avg;
    final down = value != null && avg != null && value < avg;
    final good = tile.better == 'more' ? up : tile.better == 'less' ? down : null;
    final avgColor = good == null || (!up && !down) ? s.onSurfaceVariant : (good ? c.good : c.bad);
    final extra = (tile.key == 'music' || tile.key == 'watching') && tile.note.isNotEmpty ? ' · ${tile.note}' : '';
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
      decoration: BoxDecoration(color: s.surfaceContainerLow, borderRadius: BorderRadius.circular(12)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Container(width: 8, height: 8, decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
          const SizedBox(width: 6),
          Flexible(child: Text(label, style: t.textTheme.labelMedium?.copyWith(color: s.onSurfaceVariant), overflow: TextOverflow.ellipsis)),
        ]),
        Text(show(value), style: t.textTheme.titleLarge),
        Row(children: [
          if (tile.better != 'neutral' && (up || down)) Icon(up ? Icons.arrow_upward : Icons.arrow_downward, size: 13, color: avgColor),
          Flexible(
            child: Text(avg == null ? 'no average yet' : 'avg ${show(avg)}$extra',
                style: t.textTheme.bodySmall?.copyWith(color: tile.better == 'neutral' ? s.onSurfaceVariant : avgColor), overflow: TextOverflow.ellipsis),
          ),
        ]),
      ]),
    );
  }
}

class _Apps extends StatelessWidget {
  const _Apps({required this.x});
  final DayExtras x;

  static IconData _icon(String device) => switch (device) {
        'Mac' => Icons.laptop_mac,
        'iPhone' => Icons.phone_iphone,
        'Android' => Icons.phone_android,
        'TV' => Icons.tv,
        _ => Icons.public,
      };

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    final c = context.dataColors;
    final max = x.topApps.isEmpty ? 1 : x.topApps.first.minutes;
    final doomTotal = x.doom.appMinutes + x.doom.webMinutes;
    final small = t.textTheme.bodySmall?.copyWith(color: s.onSurfaceVariant);
    return _Box(
      child: Column(children: [
        if (x.topApps.isEmpty) Align(alignment: Alignment.centerLeft, child: Text('No screen time yet', style: small)),
        for (final a in x.topApps)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 3),
            child: Row(children: [
              Expanded(
                child: Row(children: [
                  Flexible(child: Text(a.name, style: t.textTheme.bodyMedium, overflow: TextOverflow.ellipsis)),
                  if (a.doom) ...[
                    const SizedBox(width: 6),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                      decoration: BoxDecoration(color: c.doom.withValues(alpha: .14), borderRadius: BorderRadius.circular(6)),
                      child: Text('doom', style: t.textTheme.labelSmall?.copyWith(color: c.doom)),
                    ),
                  ],
                ]),
              ),
              SizedBox(
                width: 104,
                child: Row(children: [
                  Icon(_icon(a.device), size: 15, color: s.onSurfaceVariant),
                  const SizedBox(width: 4),
                  Flexible(child: Text(a.device == 'Chrome on Mac' ? 'Chrome' : a.device, style: small, overflow: TextOverflow.ellipsis)),
                ]),
              ),
              SizedBox(width: 140, child: _Line(value: a.minutes / max, color: a.doom ? c.doom : c.screen)),
              SizedBox(width: 56, child: Text(minutes(a.minutes), style: t.textTheme.bodyMedium, textAlign: TextAlign.right)),
            ]),
          ),
        const SizedBox(height: 4),
        Row(children: [
          Icon(Icons.swipe_vertical, size: 16, color: c.doom),
          const SizedBox(width: 6),
          Text('Doom ${minutes(doomTotal)} of ${minutes(x.doom.limitMin)} (apps ${minutes(x.doom.appMinutes)}, web ${minutes(x.doom.webMinutes)})', style: small),
          const SizedBox(width: 8),
          Expanded(child: _Line(value: x.doom.limitMin == 0 ? 0 : doomTotal / x.doom.limitMin, color: c.doom)),
        ]),
      ]),
    );
  }
}

class _Line extends StatelessWidget {
  const _Line({required this.value, required this.color});
  final double value;
  final Color color;
  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(3),
        child: LinearProgressIndicator(
          value: value.clamp(0, 1).toDouble(),
          minHeight: 6,
          color: color,
          backgroundColor: Theme.of(context).colorScheme.surfaceContainerHighest,
        ),
      );
}

class _Bar extends StatelessWidget {
  const _Bar({required this.label, required this.value, required this.max, required this.color});
  final String label;
  final int value, max;
  final Color color;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(children: [
        Expanded(child: Text(label, style: t.textTheme.bodyMedium, overflow: TextOverflow.ellipsis)),
        SizedBox(width: 70, child: _Line(value: max == 0 ? 0 : value / max, color: color)),
        SizedBox(width: 52, child: Text(minutes(value), textAlign: TextAlign.right, style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant))),
      ]),
    );
  }
}

/// Today as lanes on a 24-hour track (coding, music, watching, reading, doom, home · away), with a line at [now].
class DayStrip extends StatelessWidget {
  const DayStrip({super.key, required this.pieces, required this.now});
  final List<StripPiece> pieces;
  final DateTime now;

  static const lanes = [
    ('coding', 'Coding'),
    ('music', 'Music'),
    ('watching', 'Watching'),
    ('reading', 'Reading'),
    ('doom', 'Doom'),
    ('place', 'Home · away'),
  ];

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    final c = context.dataColors;
    final colors = {'coding': c.coding, 'music': c.music, 'watching': c.watch, 'reading': c.read, 'doom': c.doom, 'home': c.place, 'away': c.place};
    final label = t.textTheme.labelSmall?.copyWith(color: s.onSurfaceVariant);
    final nowMin = now.toLocal().hour * 60 + now.toLocal().minute;
    return Column(children: [
      for (final (key, name) in lanes)
        SizedBox(
          height: 16,
          child: Row(children: [
            SizedBox(width: 84, child: Text(name, style: label, maxLines: 1, softWrap: false)),
            Expanded(
              child: LayoutBuilder(builder: (context, box) {
                final w = box.maxWidth;
                final mine = pieces.where((p) => key == 'place' ? p.lane == 'home' || p.lane == 'away' : p.lane == key);
                return Stack(clipBehavior: Clip.none, children: [
                  Positioned.fill(
                    top: 3,
                    bottom: 3,
                    child: DecoratedBox(decoration: BoxDecoration(color: s.surfaceContainerHighest, borderRadius: BorderRadius.circular(3))),
                  ),
                  for (final p in mine)
                    Positioned(
                      left: w * p.startMin / 1440,
                      width: (w * (p.endMin - p.startMin) / 1440).clamp(2, w),
                      top: 3,
                      bottom: 3,
                      child: DecoratedBox(
                        decoration: BoxDecoration(
                          color: p.lane == 'away' ? null : colors[p.lane],
                          border: p.lane == 'away' ? Border.all(color: colors['away']!, width: 1.5) : null,
                          borderRadius: BorderRadius.circular(2),
                        ),
                      ),
                    ),
                  Positioned(left: w * nowMin / 1440, top: 0, bottom: 0, width: 2, child: ColoredBox(color: s.onSurface.withValues(alpha: .5))),
                ]);
              }),
            ),
          ]),
        ),
      const SizedBox(height: 2),
      Row(children: [
        const SizedBox(width: 84),
        Expanded(
          child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [for (final h in ['00', '06', '12', '18', '24']) Text(h, style: label)]),
        ),
      ]),
    ]);
  }
}
