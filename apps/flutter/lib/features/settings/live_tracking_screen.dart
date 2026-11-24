import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app/deps.dart';
import '../../core/config.dart';

/// Key-value entry: the last app event the dashboard got from the Shortcuts automation ("Instagram closed 10:41").
const liveLastKey = 'live.last';

/// The doom-scroll apps, cached in the App Group for the "Log app event" action's app picker
/// (`ios/Runner/LogAppEventIntent.swift`).
const trackedAppsFile = 'tracked-apps.json';

Future<void> openLiveTracking(BuildContext context, AppDeps deps) =>
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => LiveTrackingScreen(deps: deps)));

/// Opens the Shortcuts app (`pd/app` channel in the pd_native plugin).
Future<void> openShortcuts() async {
  try {
    await const MethodChannel('pd/app').invokeMethod<void>('openUrl', {'url': 'shortcuts://'});
  } on Exception {
    // No Shortcuts app (or not an iPhone): nothing to open.
  }
}

/// The dashboard's doom-scroll list as app names, cached in the App Group for the Shortcuts action. Null when the
/// dashboard can't be reached.
Future<List<String>?> cacheTrackedApps(AppDeps deps, Config config) async {
  try {
    final j = await deps.api(config).get('/api/settings/doom-list');
    final labels = [for (final e in (j['list'] as List? ?? const [])) (e as Map)['label'] as String];
    final group = await deps.appGroup?.call();
    if (group != null) File('${group.path}/$trackedAppsFile').writeAsStringSync(jsonEncode(labels));
    return labels;
  } on Exception {
    return null;
  }
}

/// Settings › Live app tracking (iPhone): how to make the two Shortcuts automations that run Hearth's
/// "Log app event" action when a doom-scroll app opens or closes, and the last event the dashboard got.
class LiveTrackingScreen extends StatefulWidget {
  const LiveTrackingScreen({super.key, required this.deps});
  final AppDeps deps;

  @override
  State<LiveTrackingScreen> createState() => _LiveTrackingScreenState();
}

class _LiveTrackingScreenState extends State<LiveTrackingScreen> {
  List<String>? _apps;
  String? _last;
  var _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<List<String>> _cached() async {
    final group = await widget.deps.appGroup?.call();
    final f = group == null ? null : File('${group.path}/$trackedAppsFile');
    if (f == null || !f.existsSync()) return const [];
    return (jsonDecode(f.readAsStringSync()) as List).cast<String>();
  }

  Future<void> _load() async {
    final config = await widget.deps.configs.load();
    if (config == null) return;
    final apps = await cacheTrackedApps(widget.deps, config) ?? await _cached();
    String? last;
    try {
      final s = await widget.deps.api(config).get('/api/app/status?deviceId=${Uri.encodeQueryComponent(config.installId)}');
      final sc = s['shortcuts'] as Map<String, dynamic>?;
      if (sc != null) {
        final end = DateTime.parse(sc['end'] as String).toLocal();
        final hm = '${end.hour.toString().padLeft(2, '0')}:${end.minute.toString().padLeft(2, '0')}';
        last = '${sc['app']} closed $hm';
        final min = ((sc['durationSec'] as num) / 60).round();
        await widget.deps.kv.set(liveLastKey, last);
        last = '$last · ${min < 1 ? 'under a minute' : '$min min'}';
      }
    } on Exception {
      // Offline: the steps still show.
    }
    if (!mounted) return;
    setState(() {
      _apps = apps;
      _last = last;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final scheme = t.colorScheme;
    final muted = t.textTheme.bodyMedium?.copyWith(color: scheme.onSurfaceVariant);
    Widget step(int n, String text) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 7),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            CircleAvatar(radius: 14, backgroundColor: scheme.primaryContainer, foregroundColor: scheme.onPrimaryContainer, child: Text('$n', style: const TextStyle(fontSize: 14))),
            const SizedBox(width: 12),
            Expanded(child: Text(text, style: t.textTheme.bodyMedium)),
          ]),
        );
    final apps = _apps ?? const <String>[];
    return Scaffold(
      appBar: AppBar(title: const Text('Live app tracking')),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        Text(
          "Shortcuts tells Hearth when these apps open and close, so doom-scrolling shows on the dashboard as it happens. Your Mac's exact numbers replace these the next day. iOS doesn't tell Hearth which app opened, so each app gets its own pair of automations.",
          style: muted,
        ),
        const SizedBox(height: 14),
        if (_loading && apps.isEmpty)
          const LinearProgressIndicator()
        else
          Wrap(spacing: 8, runSpacing: 8, children: [for (final a in apps) Chip(label: Text(a))]),
        const SizedBox(height: 6),
        Text('Change the list on the web: Settings › Screen time.', style: t.textTheme.bodySmall?.copyWith(color: scheme.onSurfaceVariant)),
        const SizedBox(height: 14),
        Card.filled(
          color: scheme.surfaceContainerLow,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            child: Column(children: [
              step(1, 'In Shortcuts, open Automation, tap + (New Automation) and choose App.'),
              step(2, 'Pick one app, say Instagram, tick Is Opened, and choose Run Immediately (Notify When Run off). Tap Next.'),
              step(3, 'Add the action Hearth › Log app event. Tap App and pick the same app (not Ask Each Time); Event: Opened. Done.'),
              step(4, 'Make a second one the same way with Is Closed and Event: Closed.'),
              step(5, 'Do the same for each app you use on this iPhone: two automations for each app.'),
            ]),
          ),
        ),
        const SizedBox(height: 14),
        Align(
          alignment: Alignment.centerLeft,
          child: FilledButton.icon(onPressed: openShortcuts, icon: const Icon(Icons.open_in_new), label: const Text('Open Shortcuts')),
        ),
        const SizedBox(height: 14),
        Card.filled(
          color: scheme.surfaceContainerLow,
          child: ListTile(
            leading: Icon(_last == null ? Icons.hourglass_empty : Icons.check_circle, color: _last == null ? scheme.onSurfaceVariant : null),
            title: const Text('Test it'),
            subtitle: Text(_last == null ? 'Nothing yet — open one of these apps, then come back' : 'Dashboard got: $_last'),
            trailing: IconButton(icon: const Icon(Icons.refresh), tooltip: 'Check again', onPressed: _load),
          ),
        ),
      ]),
    );
  }
}
