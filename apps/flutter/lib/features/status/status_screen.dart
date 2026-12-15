import 'dart:async';

import 'package:flutter/material.dart';

import '../../mac/helper.dart';
import 'helper_card.dart';
import 'reminders_card.dart';
import 'resign_card.dart';
import '../../mac/resign.dart';
import '../../mac/shell.dart';
import 'web_card.dart';

import '../../app/data_colors.dart';
import '../../app/deps.dart';
import '../../app/format.dart';
import '../../core/config.dart';
import '../../core/outbox.dart';
import '../../sync/sync_runner.dart';
import '../home/resign_banner.dart';
import '../setup/permissions_screen.dart';

/// What each collector last sent, problems in plain words, and "Sync now".
class StatusScreen extends StatefulWidget {
  const StatusScreen({super.key, required this.deps, required this.config});
  final AppDeps deps;
  final Config config;
  @override
  State<StatusScreen> createState() => _StatusScreenState();
}

class _StatusScreenState extends State<StatusScreen> with WidgetsBindingObserver {
  SyncReport? _report;
  int _pending = 0;
  List<FailedItem> _failed = const [];
  DateTime? _healthOldest;

  /// The Mac: when website data last reached the dashboard (the Websites card).
  DateTime? _webLast;

  /// The Mac: the Screen Time helper inside Hearth.
  HelperStatus? _helper;
  Map<ResignApp, ResignStatus> _resign = const {};
  final _resigning = <ResignApp>{};
  var _syncing = false;

  /// The iPhone app's signature end (free Apple account: 7 days).
  DateTime? _expires;

  var _checkingHelper = false;

  /// The Mac's Reminders card: macOS's notification answer, and a listener/clock that change on their own.
  String? _notifyAuth;
  StreamSubscription<Object?>? _reminderSub;
  Timer? _reminderTick;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_load());
    unawaited(_followRunning());
    final r = widget.deps.reminders;
    if (r != null) {
      _reminderSub = r.listener.changes.listen((_) {
        if (mounted) setState(() {});
      });
      _reminderTick = Timer.periodic(const Duration(seconds: 30), (_) {
        if (mounted) setState(() {});
      });
    }
  }

  /// A sync already running (Hearth syncs on open and resume) shows here when it ends, not only after a reload.
  Future<void> _followRunning() async {
    final run = widget.deps.sync.running;
    if (run == null) return;
    setState(() => _syncing = true);
    try {
      await run;
    } catch (_) {
      // Its report (or the last one) is what _load shows.
    } finally {
      if (mounted) setState(() => _syncing = false);
    }
    await _load();
  }

  /// Something reads Off (usage access, Health Connect): its permission may have just been given, so look again.
  bool get _somethingOff => _report?.items.any((i) => i.action != null) ?? false;

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_reminderSub?.cancel());
    _reminderTick?.cancel();
    super.dispose();
  }

  /// Back from System Settings (Full Disk Access turned on?): ask the helper again at once, not in up to 10 minutes.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) return;
    if (_helper?.fdaMissing == true) unawaited(_checkHelper());
    // Back from System Settings › Notifications: read the answer again.
    if (_notifyAuth == 'denied') unawaited(_load());
    if (_somethingOff && !_syncing) unawaited(_syncNow());
  }

  Future<void> _checkHelper() async {
    if (_checkingHelper || widget.deps.mac == null) return;
    setState(() => _checkingHelper = true);
    try {
      await runHelperNow(const ProcessShell(), macHelperFiles());
    } finally {
      if (mounted) setState(() => _checkingHelper = false);
    }
    await _load();
  }

  Future<void> _load() async {
    final report = await widget.deps.sync.lastReport();
    final pending = await widget.deps.sync.pending();
    final failed = await widget.deps.sync.failed();
    final expSec = widget.deps.platform.isIos ? await widget.deps.health.appExpiresAt().catchError((_) => null) : null;
    DateTime? oldest, webLast, iphoneSynced;
    try {
      final s = await widget.deps.api(widget.config).get('/api/app/status?deviceId=${Uri.encodeQueryComponent(widget.config.installId)}');
      oldest = DateTime.tryParse(((s['health'] as Map?)?['oldestBucket'] as String?) ?? '');
      webLast = DateTime.tryParse(((s['web'] as Map?)?['lastVisitAt'] as String?) ?? '');
      iphoneSynced = DateTime.tryParse(((s['screentime'] as Map?)?['iphoneSyncedTo'] as String?) ?? '');
    } catch (_) {
      // Offline: the report is enough.
    }
    final mac = widget.deps.mac;
    final HelperStatus? helper = mac == null ? null : await readHelperStatus(macHelperFiles(), mac, iphoneSyncedTo: iphoneSynced);
    final resign = {for (final r in widget.deps.resign) r.app: await r.status()};
    final auth = widget.deps.reminders == null ? null : await mac?.notifyAuth().catchError((_) => 'notDetermined');
    if (!mounted) return;
    setState(() {
      _notifyAuth = auth;
      _helper = helper;
      _resign = resign;
      _report = report;
      _pending = pending;
      _failed = failed;
      _healthOldest = oldest;
      _webLast = webLast;
      _expires = expSec == null ? null : DateTime.fromMillisecondsSinceEpoch(expSec * 1000);
    });
  }

  Future<void> _syncNow() async {
    setState(() => _syncing = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      final r = await widget.deps.sync.syncNow(widget.config);
      final bad = r.items.where((i) => !i.ok).map((i) => i.label).toList();
      messenger.showSnackBar(SnackBar(
        content: Text(r.offline ? "Couldn't reach the dashboard" : bad.isEmpty ? 'Synced' : 'Synced. ${bad.join(' and ')} needs attention'),
      ));
    } finally {
      if (mounted) setState(() => _syncing = false);
    }
    await _load();
  }

  /// The iPhone re-sign takes a few minutes (a release build and the install over Wi-Fi or the cable).
  Future<void> _resignNow(ResignJob r) async {
    if (_resigning.contains(r.app)) return;
    setState(() => _resigning.add(r.app));
    try {
      await r.resignNow();
    } finally {
      if (mounted) setState(() => _resigning.remove(r.app));
    }
    await _load();
  }

  Future<void> _fix(String action) async {
    switch (action) {
      case 'usage_access':
        await widget.deps.usage.openAccessSettings();
      case 'health_install':
        await widget.deps.health.openSettings();
      default:
        try {
          await widget.deps.health.requestPermissions();
        } catch (_) {
          await widget.deps.health.openSettings();
        }
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final scheme = t.colorScheme;
    final now = widget.deps.now();
    final r = _report;
    final dashboardSub = r == null
        ? 'Not synced yet · ${widget.config.deviceName}'
        : r.offline
            // The iPhone reaches the dashboard only through Tailscale.
            ? (widget.deps.platform.isIos ? "Can't reach it — turn on Tailscale" : 'Not reachable at the last sync · ${widget.config.deviceName}')
            : viaName(r.via) == 'Tailscale'
                ? 'via Tailscale · ${widget.config.deviceName}'
                : 'via home Wi-Fi (Tailscale is off) · ${widget.config.deviceName}';

    return Scaffold(
      appBar: AppBar(title: const Text('Sync')),
      body: SafeArea(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          ListTile(
            leading: CircleAvatar(backgroundColor: scheme.primaryContainer, foregroundColor: scheme.onPrimaryContainer, child: const Icon(Icons.dns_outlined)),
            title: const Text('Dashboard'),
            subtitle: Text(dashboardSub),
          ),
          Expanded(
            child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 16), children: [
              if (r == null)
                _StatusCard(title: 'Nothing sent yet', lines: const ['Tap Sync now to send this phone\'s data.'])
              else
                for (final item in r.items) ...[
                  _StatusCard(
                    title: item.label,
                    badge: _badge(item),
                    good: item.ok,
                    lines: [
                      if (item.ok) '${item.summary.isEmpty ? 'Sent' : item.summary} · ${when(item.at, now)}',
                      if (item.problem != null) item.problem!,
                      if (!item.ok && item.lastOkAt != null) 'Last sent ${when(item.lastOkAt!, now)}',
                      if (item.key == 'health' && _healthOldest != null) 'Bringing in history: back to ${shortDate(_healthOldest!.toLocal())} so far',
                    ],
                    action: item.action == null ? null : (_actionLabel(item.action!), () => _fix(item.action!)),
                  ),
                  const SizedBox(height: 12),
                ],
              if (_expires != null) ...[
                _StatusCard(
                  title: "Hearth's signature",
                  badge: resignText(_expires, now, widget.deps.platform) == null ? null : (resignText(_expires, now, widget.deps.platform)!.urgent ? 'Today' : 'Soon'),
                  lines: ['Signed until ${shortDayDate(_expires!)}, ${clock(_expires!)}. Re-sign from the Mac with the iPhone plugged in or on the same Wi-Fi.'],
                ),
                const SizedBox(height: 12),
              ],
              if (widget.deps.platform.isMac) ...[
                HelperCard(
                  status: _helper,
                  now: now,
                  onOpenSettings: () => unawaited(_helper?.agent == 'requiresApproval'
                      ? widget.deps.mac?.openUrl(Uri.parse('x-apple.systempreferences:com.apple.LoginItems-Settings.extension'))
                      : widget.deps.mac?.openFullDiskAccess()),
                  onShowLog: () => unawaited(widget.deps.mac?.openUrl(Uri.file(macHelperFiles().log.path))),
                  onCheckAgain: _checkingHelper ? null : () => unawaited(_checkHelper()),
                ),
                const SizedBox(height: 12),
                for (final r in widget.deps.resign) ...[
                  ResignCard(
                    app: r.app,
                    status: _resign[r.app],
                    now: now,
                    busy: _resigning.contains(r.app),
                    onResign: () => unawaited(_resignNow(r)),
                    onShowLog: () => unawaited(widget.deps.mac?.openUrl(Uri.file(r.log.path))),
                  ),
                  const SizedBox(height: 12),
                ],
                WebCard(lastVisitAt: _webLast, now: now),
                const SizedBox(height: 12),
                if (widget.deps.reminders case final r?) ...[
                  RemindersCard(
                    listener: r.listener.state,
                    notifications: _notifyAuth,
                    status: r.status.current(now),
                    nextEyeBreak: r.eyes.nextAt,
                    now: now,
                    onOpenDashboardSettings: () =>
                        unawaited(widget.deps.mac?.openUrl(widget.config.urls.first.replace(path: '/settings', fragment: 'reminders'))),
                    onOpenNotificationSettings: () => unawaited(
                        widget.deps.mac?.openUrl(Uri.parse('x-apple.systempreferences:com.apple.Notifications-Settings.extension'))),
                  ),
                  const SizedBox(height: 12),
                ],
              ],
              _StatusCard(
                title: 'Waiting to send',
                lines: [
                  if (_pending == 0 && _failed.isEmpty) 'Nothing waiting',
                  if (_pending > 0) '$_pending waiting for the dashboard',
                  for (final f in _failed) 'Refused: ${f.path} — ${f.error ?? 'no reason given'}',
                ],
              ),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(24, 8, 24, 24),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              FilledButton.icon(
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)),
                onPressed: _syncing ? null : _syncNow,
                icon: _syncing ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.sync),
                label: Text(_syncing ? 'Syncing…' : 'Sync now'),
              ),
              const SizedBox(height: 8),
              TextButton(
                onPressed: () async {
                  await Navigator.of(context).push(MaterialPageRoute<void>(
                    builder: (_) => PermissionsScreen(deps: widget.deps, onDone: (ctx) => Navigator.of(ctx).pop()),
                  ));
                  if (mounted && _somethingOff && !_syncing) await _syncNow();
                },
                child: const Text('Permissions'),
              ),
            ]),
          ),
        ]),
      ),
    );
  }

  static String _badge(CollectorReport i) {
    if (i.ok) return 'OK';
    if (i.action == 'usage_access' || i.action == 'health_permissions' || i.action == 'health_install') return 'Off';
    if ((i.problem ?? '').contains('read limit')) return 'Paused';
    return 'Problem';
  }

  static String _actionLabel(String action) => switch (action) {
        'health_install' => 'Install',
        'health_permissions' => 'Allow',
        _ => 'Turn on',
      };
}

class _StatusCard extends StatelessWidget {
  const _StatusCard({required this.title, required this.lines, this.badge, this.good = false, this.action});
  final String title;
  final String? badge;
  final bool good;
  final List<String> lines;
  final (String, VoidCallback)? action;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final scheme = t.colorScheme;
    final goodColor = context.dataColors.good;
    return Card.filled(
      margin: EdgeInsets.zero,
      color: scheme.surfaceContainerLow,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(child: Text(title, style: t.textTheme.titleMedium)),
            if (badge != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                decoration: BoxDecoration(
                  color: good ? goodColor.withValues(alpha: 0.18) : scheme.errorContainer,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(badge!, style: t.textTheme.labelMedium?.copyWith(color: good ? goodColor : scheme.onErrorContainer)),
              ),
          ]),
          const SizedBox(height: 6),
          for (final l in lines) Text(l, style: t.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant)),
          if (action != null) ...[
            const SizedBox(height: 10),
            FilledButton.tonal(onPressed: action!.$2, child: Text(action!.$1)),
          ],
        ]),
      ),
    );
  }
}
