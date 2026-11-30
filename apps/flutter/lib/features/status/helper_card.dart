import 'package:flutter/material.dart';

import '../../app/format.dart';
import '../../mac/helper.dart';

/// "Screen time on this Mac" on the Mac's Sync screen (approved build 4 mockup (d)): the last upload, how far the
/// iPhone is synced, and what needs the user (Full Disk Access, or allowing the helper in Login Items).
class HelperCard extends StatelessWidget {
  const HelperCard({super.key, required this.status, required this.now, required this.onOpenSettings, required this.onShowLog, this.onCheckAgain});
  final HelperStatus? status;
  final DateTime now;
  final VoidCallback onOpenSettings, onShowLog;

  /// Runs the helper now and reads the card again (null while that runs).
  final VoidCallback? onCheckAgain;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final sc = t.colorScheme;
    final s = status;
    final approval = s?.agent == 'requiresApproval';
    final bad = s != null && (s.fdaMissing || approval || s.agent == 'notFound');
    final small = t.textTheme.bodyMedium?.copyWith(color: sc.onSurfaceVariant);
    Widget kv(String k, String v) => Padding(
          padding: const EdgeInsets.only(top: 2),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(width: 150, child: Text(k, style: small)),
            Expanded(child: Text(v, style: t.textTheme.bodyMedium)),
          ]),
        );
    return Card.filled(
      margin: EdgeInsets.zero,
      color: sc.surfaceContainerLow,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: bad ? BorderSide(color: sc.error, width: 2) : BorderSide.none),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(Icons.laptop_mac, color: sc.onSurfaceVariant),
            const SizedBox(width: 10),
            Expanded(child: Text('Screen time on this Mac', style: t.textTheme.titleMedium)),
            _Badge(text: s == null ? '…' : bad ? 'Needs you' : 'OK', bad: bad),
          ]),
          const SizedBox(height: 8),
          if (s != null && s.fdaMissing) ...[
            _Error("Full Disk Access is off for Hearth, so the Mac's and the iPhone's screen time can't be read. Nothing is lost yet: the Mac keeps about a week."),
            const SizedBox(height: 6),
            Text('System Settings › Privacy & Security › Full Disk Access › turn on Hearth (or +, then pick Hearth in Applications).', style: small),
          ],
          if (approval) ...[
            _Error("Hearth's screen-time helper is waiting for your OK: System Settings › General › Login Items › allow Hearth."),
          ],
          if (s?.agent == 'notFound') _Error("Hearth's screen-time helper is missing from the app: reinstall Hearth."),
          kv('Last upload', s?.lastSuccess == null ? 'Not yet' : when(s!.lastSuccess!, now)),
          if (s?.iphoneSyncedTo != null) kv('iPhone synced to', "${when(s!.iphoneSyncedTo!, now)} (the iPhone's data reaches the Mac up to a day late)"),
          kv('Runs', 'Every 10 minutes, from inside Hearth'),
          const SizedBox(height: 8),
          Row(children: [
            if (s != null && (s.fdaMissing || approval))
              FilledButton.icon(onPressed: onOpenSettings, icon: const Icon(Icons.open_in_new, size: 18), label: const Text('Open Settings')),
            if (s != null && s.fdaMissing) TextButton(onPressed: onCheckAgain, child: const Text('Check again')),
            TextButton(onPressed: onShowLog, child: const Text('Show Log')),
          ]),
        ]),
      ),
    );
  }
}

class _Error extends StatelessWidget {
  const _Error(this.text);
  final String text;
  @override
  Widget build(BuildContext context) {
    final sc = Theme.of(context).colorScheme;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(color: sc.errorContainer, borderRadius: BorderRadius.circular(8)),
      child: Text(text, style: Theme.of(context).textTheme.bodyMedium?.copyWith(color: sc.onErrorContainer)),
    );
  }
}

class _Badge extends StatelessWidget {
  const _Badge({required this.text, required this.bad});
  final String text;
  final bool bad;
  @override
  Widget build(BuildContext context) {
    final sc = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(color: bad ? sc.errorContainer : sc.secondaryContainer, borderRadius: BorderRadius.circular(8)),
      child: Text(text, style: Theme.of(context).textTheme.labelMedium?.copyWith(color: bad ? sc.onErrorContainer : sc.onSecondaryContainer)),
    );
  }
}
