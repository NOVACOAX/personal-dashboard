import 'package:flutter/material.dart';

import '../../app/format.dart';
import '../../mac/resign.dart';

/// An app's "iPhone signature" on the Mac's Sync screen (approved build 4 mockup (d)): the days left, the last re-sign, Re-sign
/// now and Show Log; a failure in red with Retry. Built from a branch, it only shows the days left.
class ResignCard extends StatelessWidget {
  const ResignCard({super.key, required this.app, required this.status, required this.now, required this.onResign, required this.onShowLog, this.busy = false});
  final ResignApp app;
  final ResignStatus? status;
  final DateTime now;
  final VoidCallback onResign, onShowLog;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final sc = t.colorScheme;
    final s = status;
    final small = t.textTheme.bodyMedium?.copyWith(color: sc.onSurfaceVariant);
    final days = s?.secondsLeft == null ? null : (s!.secondsLeft! / 86400).floor();
    final failed = s?.failed;
    Widget kv(String k, String v) => Padding(
          padding: const EdgeInsets.only(top: 2),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(width: 150, child: Text(k, style: small)),
            Expanded(child: Text(v, style: t.textTheme.bodyMedium)),
          ]),
        );
    final until = s?.secondsLeft == null || s?.checkedAt == null ? null : s!.checkedAt!.add(Duration(seconds: s.secondsLeft!));
    return Card.filled(
      margin: EdgeInsets.zero,
      color: sc.surfaceContainerLow,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: failed != null ? BorderSide(color: sc.error, width: 2) : BorderSide.none),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(Icons.phone_iphone, color: sc.onSurfaceVariant),
            const SizedBox(width: 10),
            Expanded(child: Text("${app.label}'s iPhone signature", style: t.textTheme.titleMedium)),
            if (days != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                decoration: BoxDecoration(color: days <= 2 ? sc.errorContainer : sc.secondaryContainer, borderRadius: BorderRadius.circular(8)),
                child: Text(days == 1 ? '1 day left' : '$days days left', style: t.textTheme.labelMedium),
              ),
          ]),
          const SizedBox(height: 8),
          if (s != null && s.repo == null) Text("Hearth doesn't know its checkout yet: install it with tool/install_mac_app.sh.", style: small),
          if (s != null && s.repo != null && !s.onMain) ...[
            Text(app == ResignApp.hearth ? 'Hearth was built from a branch: re-signing stays with Hearth Re-sign' : 'Hearth was built from a branch: ${app.label} is re-signed only from here', style: small),
            const SizedBox(height: 4),
          ],
          if (failed != null) ...[
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(color: sc.errorContainer, borderRadius: BorderRadius.circular(8)),
              child: Text('Re-sign failed: $failed', style: t.textTheme.bodyMedium?.copyWith(color: sc.onErrorContainer)),
            ),
            const SizedBox(height: 4),
          ],
          if (until != null) kv('Signed until', '${shortDayDate(until.toLocal())}, ${clock(until)}'),
          if (s?.lastResign != null) kv('Last re-sign', when(s!.lastResign!.at, now)),
          if (s != null && s.onMain && failed == null) kv('Next check', 'At 20:00 — it re-signs with 3 days left, when the iPhone is home'),
          const SizedBox(height: 8),
          Row(children: [
            if (s?.repo != null)
              busy
                  ? const Padding(padding: EdgeInsets.all(8), child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)))
                  : failed != null
                      ? FilledButton.icon(onPressed: onResign, icon: const Icon(Icons.refresh, size: 18), label: const Text('Retry'))
                      : FilledButton.tonalIcon(onPressed: onResign, icon: const Icon(Icons.refresh, size: 18), label: const Text('Re-sign now')),
            TextButton(onPressed: onShowLog, child: const Text('Show Log')),
          ]),
        ]),
      ),
    );
  }
}
