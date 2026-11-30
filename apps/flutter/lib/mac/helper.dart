import 'dart:convert';
import 'dart:io';

import 'mac_channel.dart';
import 'mac_runtime.dart';
import 'shell.dart';

/// The Screen Time helper's files (`mac-helper/`): its state, its log, and the old standalone install that Hearth
/// replaces (spec §3.5).
class HelperFiles {
  HelperFiles({required this.home});
  final String home;

  static const oldLabel = 'com.personal-dashboard.screentime';
  static const newLabel = 'app.hearth.dashboard.screentime';

  String get _support => '$home/Library/Application Support/PersonalDashboard';
  File get state => File('$_support/screentime-state.json');
  File get log => File('$home/Library/Logs/personal-dashboard-screentime.log');
  File get env => File('$home/.config/personal-dashboard/helper.env');
  File get oldPlist => File('$home/Library/LaunchAgents/$oldLabel.plist');

  /// The old install's binary and its unsigned copy (helper.env and the state stay: the new agent uses them).
  List<File> get oldBinaries => [File('$_support/screentime-helper'), File('$_support/screentime-helper.unsigned')];
}

/// This Mac's helper files, under the real home folder (Hearth isn't sandboxed).
HelperFiles macHelperFiles() => HelperFiles(home: Platform.environment['HOME'] ?? '');

/// What the "Screen time on this Mac" card shows.
class HelperStatus {
  const HelperStatus({
    required this.agent,
    required this.lastSuccess,
    required this.lastSuccessLabel,
    required this.iphoneSyncedTo,
    required this.fdaMissing,
    required this.lastLine,
  });

  /// Hearth's launch agent: `enabled`, `requiresApproval`, `notRegistered` or `notFound`.
  final String agent;
  final DateTime? lastSuccess;
  final String? lastSuccessLabel;

  /// How far the iPhone's screen time reaches on the dashboard (`/api/app/status`).
  final DateTime? iphoneSyncedTo;

  /// The newest upload-or-permission line in the log is the Full Disk Access one.
  final bool fdaMissing;
  final String? lastLine;
}

/// Reads the helper's state file and log, and its agent's status.
Future<HelperStatus> readHelperStatus(HelperFiles f, MacChannel channel, {DateTime? iphoneSyncedTo}) async {
  String? agent;
  try {
    agent = await channel.helperStatus();
  } catch (_) {
    agent = 'unknown';
  }
  DateTime? last;
  String? label;
  try {
    final j = jsonDecode(f.state.readAsStringSync()) as Map<String, dynamic>;
    final s = j['lastSuccess'] as num?;
    if (s != null) last = DateTime.fromMillisecondsSinceEpoch((s * 1000).round());
    label = j['lastSuccessLabel'] as String?;
  } catch (_) {
    // No state yet: never uploaded.
  }
  final lines = _tail(f.log);
  final relevant = lines.lastWhere((l) => l.contains('Full Disk Access') || l.contains(' sent '), orElse: () => '');
  return HelperStatus(
    agent: agent,
    lastSuccess: last,
    lastSuccessLabel: label,
    iphoneSyncedTo: iphoneSyncedTo,
    fdaMissing: relevant.contains('Full Disk Access'),
    lastLine: lines.isEmpty ? null : lines.last,
  );
}

/// Runs the helper now (it otherwise runs every 10 minutes), e.g. right after Full Disk Access is turned on, and waits
/// up to [wait] for its answer to reach the log, so the card can be read again at once.
Future<void> runHelperNow(Shell shell, HelperFiles files, {Duration wait = const Duration(seconds: 20), Duration poll = const Duration(milliseconds: 500)}) async {
  int size() => files.log.existsSync() ? files.log.lengthSync() : 0;
  final before = size();
  final uid = (await shell.run('/usr/bin/id', ['-u'])).out.trim();
  await shell.run('/bin/launchctl', ['kickstart', 'gui/$uid/${HelperFiles.newLabel}']);
  final end = DateTime.now().add(wait);
  while (DateTime.now().isBefore(end)) {
    await Future<void>.delayed(poll);
    if (size() != before) return;
  }
}

List<String> _tail(File log) {
  if (!log.existsSync()) return const [];
  final r = log.openSync();
  try {
    final len = r.lengthSync();
    r.setPositionSync(len > 16384 ? len - 16384 : 0);
    return utf8.decode(r.readSync(16384), allowMalformed: true).split('\n').where((l) => l.trim().isNotEmpty).toList();
  } finally {
    r.closeSync();
  }
}

/// Moves the Screen Time helper into Hearth without a gap (spec §3.5): registers Hearth's own agent, and removes the
/// old standalone agent only after Hearth's agent has uploaded once (its label in the state file). Both may send in
/// between; uploads upsert, so nothing doubles. Also brings Hearth's window to the front when Full Disk Access goes
/// missing, since nothing else would tell the user.
class HelperMoveOver implements MacJob {
  HelperMoveOver(this.shell, this.files, this.channel);
  final Shell shell;
  final HelperFiles files;
  final MacChannel channel;
  var _fdaMissing = false;

  @override
  Future<void> step() async {
    if (await channel.helperStatus() != 'enabled') await channel.registerHelper();
    final s = await readHelperStatus(files, channel);
    if (s.fdaMissing && !_fdaMissing) await channel.showSync();
    _fdaMissing = s.fdaMissing;
    if (s.lastSuccessLabel != HelperFiles.newLabel || !files.oldPlist.existsSync()) return;
    final uid = (await shell.run('/usr/bin/id', ['-u'])).out.trim();
    await shell.run('/bin/launchctl', ['bootout', 'gui/$uid/${HelperFiles.oldLabel}']);
    for (final f in [files.oldPlist, ...files.oldBinaries]) {
      if (f.existsSync()) f.deleteSync();
    }
  }
}
