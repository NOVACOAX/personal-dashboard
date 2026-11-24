import 'package:flutter/material.dart';

import '../../app/format.dart';
import '../../app/platform.dart';

/// The iPhone app is signed by the user's free Apple account for 7 days, then won't open until it's re-signed from the
/// Mac. From 2 days before (calendar days, as the dashboard counts them) Today says when; on the last day it's urgent.
/// Null on Android and when the expiry isn't known.
({String text, bool urgent})? resignText(DateTime? expiresAt, DateTime now, AppPlatform platform) {
  if (!platform.isIos || expiresAt == null) return null;
  final e = expiresAt.toLocal();
  final n = now.toLocal();
  final daysLeft = DateTime(e.year, e.month, e.day).difference(DateTime(n.year, n.month, n.day)).inDays;
  if (daysLeft > 2) return null;
  if (daysLeft <= 0) {
    return (text: 'Hearth stops working today at ${clock(e)} — re-sign it from the Mac', urgent: true);
  }
  return (text: 'Hearth stops working on ${shortDayDate(e)} — re-sign it from the Mac', urgent: false);
}

/// The re-sign steps, shown from the banner's How.
Future<void> showResignSteps(BuildContext context) => showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (c) {
        final t = Theme.of(c);
        return Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 32),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Re-sign Hearth', style: t.textTheme.headlineSmall),
            const SizedBox(height: 12),
            Text(
              'Plug the iPhone into the Mac, or have both on the same Wi-Fi, with the iPhone unlocked. On the Mac, run '
              'apps/flutter/tool/ios_resign.sh (or ask Claude to). It installs over this copy: Hearth keeps its data and '
              'its token, and works for 7 more days.',
              style: t.textTheme.bodyMedium,
            ),
          ]),
        );
      },
    );

/// Today's banner (approved mockup build3.html, section c). Draws nothing until 2 days before the expiry.
class ResignBanner extends StatelessWidget {
  const ResignBanner({super.key, required this.expiresAt, required this.now, required this.platform});
  final DateTime? expiresAt;
  final DateTime now;
  final AppPlatform platform;

  @override
  Widget build(BuildContext context) {
    final r = resignText(expiresAt, now, platform);
    if (r == null) return const SizedBox.shrink();
    final scheme = Theme.of(context).colorScheme;
    final bg = r.urgent ? scheme.errorContainer : scheme.tertiaryContainer;
    final fg = r.urgent ? scheme.onErrorContainer : scheme.onTertiaryContainer;
    return Card.filled(
      color: bg,
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 8, 8),
        child: Row(children: [
          Icon(Icons.event_busy, color: fg),
          const SizedBox(width: 12),
          Expanded(child: Text(r.text, style: TextStyle(color: fg))),
          TextButton(onPressed: () => showResignSteps(context), style: TextButton.styleFrom(foregroundColor: fg), child: const Text('How')),
        ]),
      ),
    );
  }
}
