import 'package:flutter/material.dart';

import '../../app/format.dart';

/// The Mac's Sync screen: when the browser extension's website time last reached the dashboard
/// (`/api/app/status` `web.lastVisitAt`). Older than two days, it says so in red: the extension is likely off.
class WebCard extends StatelessWidget {
  const WebCard({super.key, required this.lastVisitAt, required this.now});
  final DateTime? lastVisitAt;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final s = t.colorScheme;
    final last = lastVisitAt;
    final quiet = last == null || now.difference(last) > const Duration(hours: 48);
    final line = last == null
        ? 'No website data yet. Is the extension on in Chrome?'
        : quiet
            ? 'No website data for ${now.difference(last).inDays} days (${when(last, now)}). Is the extension on in Chrome?'
            : 'Last visit ${when(last, now)}';
    return Card.filled(
      margin: EdgeInsets.zero,
      color: s.surfaceContainerLow,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(Icons.public, color: s.onSurfaceVariant),
            const SizedBox(width: 10),
            Expanded(child: Text('Websites', style: t.textTheme.titleMedium)),
            _Badge(text: quiet ? 'Quiet' : 'OK', good: !quiet),
          ]),
          const SizedBox(height: 6),
          Text(line, style: t.textTheme.bodyMedium?.copyWith(color: quiet ? s.error : s.onSurfaceVariant)),
        ]),
      ),
    );
  }
}

class _Badge extends StatelessWidget {
  const _Badge({required this.text, required this.good});
  final String text;
  final bool good;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: good ? s.secondaryContainer : s.surfaceContainerHighest, borderRadius: BorderRadius.circular(8)),
      child: Text(text, style: Theme.of(context).textTheme.labelMedium),
    );
  }
}
