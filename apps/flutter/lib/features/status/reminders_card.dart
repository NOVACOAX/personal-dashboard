import 'package:flutter/material.dart';

import '../../app/format.dart';
import '../../mac/reminder_listener.dart';
import '../../mac/reminder_status.dart';

/// The listener's line on the Reminders card.
String listenerLine(ListenerState s) => switch (s) {
      ListenerState.listening => 'Listening for reminders',
      ListenerState.noKind => "Set this Mac's kind in Settings › Reminders",
      ListenerState.notSetUp => "Reminders aren't set up on the server",
      ListenerState.failing => "Can't reach ntfy — retrying",
      ListenerState.connecting => 'Connecting…',
    };

/// The notifications line: macOS's answer for Hearth.
String notificationsLine(String? auth) => switch (auth) {
      'authorized' => 'Allowed',
      'denied' => 'Turned off — allow Hearth in System Settings › Notifications',
      null => '…',
      _ => 'Not asked yet',
    };

/// The eye-break line: when the next one is due, why they wait, or Off.
String eyeBreakLine(ReminderStatus s, DateTime? next, DateTime now) {
  if (!s.eyeOn) return 'Off';
  if (s.quiet) {
    if (s.reason == 'paused') return 'Paused for today';
    final until = s.until == null ? '' : ' until ${clock(s.until!)}';
    return 'Paused: ${s.reason ?? 'quiet'}$until';
  }
  if (next == null) return 'Waiting: video playing or away';
  final min = next.difference(now).inSeconds / 60;
  return min <= 1 ? 'Next in under a minute' : 'Next in ${min.ceil()} min';
}

/// "Reminders" on the Mac's Sync screen (stage 3 build 3): the ntfy listener, macOS's notification permission, and
/// the eye breaks.
class RemindersCard extends StatelessWidget {
  const RemindersCard({
    super.key,
    required this.listener,
    required this.notifications,
    required this.status,
    required this.nextEyeBreak,
    required this.now,
    required this.onOpenDashboardSettings,
    required this.onOpenNotificationSettings,
  });

  final ListenerState listener;

  /// `authorized`, `denied`, `notDetermined`, or null while asking.
  final String? notifications;
  final ReminderStatus status;
  final DateTime? nextEyeBreak;
  final DateTime now;
  final VoidCallback onOpenDashboardSettings, onOpenNotificationSettings;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final sc = t.colorScheme;
    final small = t.textTheme.bodyMedium?.copyWith(color: sc.onSurfaceVariant);
    final listenerBad = listener == ListenerState.noKind || listener == ListenerState.notSetUp || listener == ListenerState.failing;
    final denied = notifications == 'denied';
    final bad = listenerBad || denied;
    Widget row(String k, String v, {bool error = false}) => Padding(
          padding: const EdgeInsets.only(top: 2),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(width: 150, child: Text(k, style: small)),
            Expanded(child: Text(v, style: t.textTheme.bodyMedium?.copyWith(color: error ? sc.error : null))),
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
            Icon(Icons.notifications_outlined, color: sc.onSurfaceVariant),
            const SizedBox(width: 10),
            Expanded(child: Text('Reminders', style: t.textTheme.titleMedium)),
          ]),
          const SizedBox(height: 8),
          row('Listener', listenerLine(listener), error: listenerBad),
          row('Notifications', notificationsLine(notifications), error: denied),
          row('Eye breaks', eyeBreakLine(status, nextEyeBreak, now)),
          if (listener == ListenerState.noKind || denied) ...[
            const SizedBox(height: 8),
            Wrap(spacing: 8, runSpacing: 8, children: [
              if (listener == ListenerState.noKind)
                FilledButton.icon(onPressed: onOpenDashboardSettings, icon: const Icon(Icons.open_in_new, size: 18), label: const Text('Open Settings')),
              if (denied)
                FilledButton.icon(onPressed: onOpenNotificationSettings, icon: const Icon(Icons.open_in_new, size: 18), label: const Text('Open System Settings')),
            ]),
          ],
        ]),
      ),
    );
  }
}
