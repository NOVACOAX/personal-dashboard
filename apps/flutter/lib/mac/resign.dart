import 'dart:convert';
import 'dart:io';

import '../core/kv.dart';
import 'mac_channel.dart';
import 'mac_runtime.dart';
import 'shell.dart';

/// What the "iPhone signature" card shows.
class ResignStatus {
  const ResignStatus({required this.secondsLeft, required this.checkedAt, required this.lastResign, required this.failed, required this.onMain, required this.repo});

  /// The iPhone app's profile, as of the last check (`ios_resign.sh --check`).
  final int? secondsLeft;
  final DateTime? checkedAt;

  /// The last successful re-sign and the date it gave ("works until …").
  final ({DateTime at, String until})? lastResign;

  /// Why the last re-sign failed (the script's last line), until one succeeds.
  final String? failed;

  /// Hearth was built from the main checkout: only then does it re-sign by itself and replace Hearth Re-sign.
  final bool onMain;

  /// The checkout that builds the iPhone app (`~/.config/personal-dashboard/hearth-repo`), null if unknown.
  final String? repo;
}

/// The iPhone's weekly re-sign, done by Hearth (spec §3.6; it replaces Hearth Re-sign). Once a local day at 20:00,
/// or at the first tick after a missed 20:00 (the Mac slept), it checks the iPhone app's profile and re-signs it with
/// 3 days or less left. A failure brings Hearth's window up on the card. After the first successful check from the
/// main checkout it removes Hearth Re-sign.
class ResignJob implements MacJob {
  ResignJob({required this.shell, required this.kv, required this.now, required this.channel, required this.repo, String? home})
      : home = home ?? Platform.environment['HOME'] ?? '';

  final Shell shell;
  final KeyValueStore kv;
  final DateTime Function() now;
  final MacChannel channel;
  final String? repo;
  final String home;

  static const threshold = 259200; // 3 days
  static const _kChecked = 'resign.lastCheckAt';
  static const _kLeft = 'resign.secondsLeft';
  static const _kLeftAt = 'resign.secondsLeftAt';
  static const _kFailed = 'resign.failed';
  static const _kLast = 'resign.last';
  static const _kMoved = 'resign.movedOver';
  static const _kOffWarned = 'resign.offWarned';

  /// One script run at a time: the 20:00 re-sign and Re-sign now share it.
  Future<void>? _running;

  File get log => File('$home/Library/Logs/Hearth Re-sign.log');
  String get _script => '$repo/apps/flutter/tool/ios_resign.sh';

  /// The same PATH as Hearth Re-sign had: Xcode's tools, Homebrew, rbenv's Ruby (CocoaPods).
  Map<String, String> get _env => {
        ...Platform.environment,
        'HOME': home,
        'PATH': '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:$home/.rbenv/shims',
      };

  Future<bool> _onMain() async {
    final r = repo;
    if (r == null) return false;
    final out = await shell.run('/usr/bin/git', ['-C', r, 'rev-parse', '--abbrev-ref', 'HEAD']);
    return out.code == 0 && out.out.trim() == 'main';
  }

  /// The last 20:00 that has passed.
  DateTime _deadline(DateTime t) {
    final today = DateTime(t.year, t.month, t.day, 20);
    return t.isBefore(today) ? today.subtract(const Duration(days: 1)) : today;
  }

  @override
  Future<void> step() => _running ?? _step();

  Future<void> _step() async {
    if (repo == null) return;
    final t = now();
    final onMain = await _onMain();
    // From main, the first tick takes over from Hearth Re-sign at once (not at 20:00, when its own job runs).
    if (onMain && await kv.get(_kMoved) != 'yes') {
      final left = await _check();
      if (left != null) await _moveOver();
    }
    // Hearth Re-sign is gone, and this Hearth was built from a branch: nobody re-signs. Say so, once.
    if (!onMain && await kv.get(_kMoved) == 'yes' && await kv.get(_kOffWarned) != 'yes') {
      await kv.set(_kFailed, 'Automatic re-sign is off: Hearth was installed from a branch. Run tool/install_mac_app.sh from the main checkout.');
      await kv.set(_kOffWarned, 'yes');
      await channel.showSync();
    }
    final last = DateTime.tryParse(await kv.get(_kChecked) ?? '');
    if (last == null) {
      // A fresh install starts counting from now: the first daily check is at the next 20:00.
      await kv.set(_kChecked, t.toIso8601String());
      return;
    }
    if (!last.isBefore(_deadline(t))) return;
    await kv.set(_kChecked, t.toIso8601String());
    final left = await _check(daily: true, onMain: onMain);
    if (left == null) {
      await kv.set(_kFailed, "The iPhone's signature couldn't be checked: is $repo still there?");
      await channel.showSync();
      return;
    }
    if (left <= threshold && onMain) await _resign(force: false);
  }

  /// Seconds left on the iPhone app's profile, or null when the script failed.
  Future<int?> _check({bool daily = false, bool onMain = true}) async {
    final check = await shell.run(_script, ['--check'], env: _env);
    final left = int.tryParse(check.out.trim().split('\n').last.trim());
    if (check.code != 0 || left == null) {
      await _log('check failed: ${check.out.trim()}');
      return null;
    }
    await _saveLeft(left);
    if (daily) await _log('daily check: ${left ~/ 3600} hours left on the iPhone\'s profile${onMain ? '' : ' (built from a branch: only checking)'}');
    return left;
  }

  /// Re-sign now, with a fresh 7 days (the card's Re-sign now and Retry).
  Future<void> resignNow() => _resign(force: true);

  Future<void> _resign({required bool force}) => _running ??= () async {
        try {
          await _resignOnce(force: force);
        } finally {
          _running = null;
        }
      }();

  Future<void> _resignOnce({required bool force}) async {
    await _log('re-signing Hearth ${force ? '--force' : '(due)'}');
    final r = await shell.run(_script, [if (force) '--force'], env: _env);
    await _append(r.out);
    final lines = r.out.split('\n').map((l) => l.trim()).where((l) => l.isNotEmpty).toList();
    if (r.code == 0) {
      final until = RegExp(r'works until (.+)$').firstMatch(lines.lastWhere((l) => l.contains('works until'), orElse: () => ''))?.group(1) ?? '';
      await kv.set(_kLast, jsonEncode({'at': now().toIso8601String(), 'until': until.replaceAll(' (UTC).', '').replaceAll(' (UTC)', '')}));
      await kv.set(_kFailed, '');
      await kv.set(_kOffWarned, '');
      await _log('done');
      final check = await shell.run(_script, ['--check'], env: _env);
      final left = int.tryParse(check.out.trim().split('\n').last.trim());
      if (left != null) await _saveLeft(left);
      return;
    }
    await kv.set(_kFailed, lines.isEmpty ? 'The re-sign script failed' : lines.last);
    await _log('failed');
    await channel.showSync();
  }

  /// Hearth Re-sign's job and app go once Hearth has checked from the main checkout (never from a branch).
  Future<void> _moveOver() async {
    if (await kv.get(_kMoved) == 'yes') return;
    final plist = File('$home/Library/LaunchAgents/app.hearth.hearth-resign.plist');
    final app = Directory('$home/Applications/Hearth Re-sign.app');
    if (plist.existsSync() || app.existsSync()) {
      final uid = (await shell.run('/usr/bin/id', ['-u'])).out.trim();
      await shell.run('/bin/launchctl', ['bootout', 'gui/$uid/app.hearth.hearth-resign']);
      if (plist.existsSync()) plist.deleteSync();
      if (app.existsSync()) app.deleteSync(recursive: true);
      await _log('Hearth now re-signs the iPhone: removed Hearth Re-sign');
    }
    await kv.set(_kMoved, 'yes');
  }

  Future<void> _saveLeft(int left) async {
    await kv.set(_kLeft, '$left');
    await kv.set(_kLeftAt, now().toIso8601String());
  }

  /// How long the iPhone app has, asked again when the last answer is over an hour old.
  Future<void> _freshLeft() async {
    final at = DateTime.tryParse(await kv.get(_kLeftAt) ?? '');
    if (repo == null || (at != null && now().difference(at) < const Duration(hours: 1))) return;
    final check = await shell.run(_script, ['--check'], env: _env);
    final left = int.tryParse(check.out.trim().split('\n').last.trim());
    if (check.code == 0 && left != null) await _saveLeft(left);
  }

  Future<ResignStatus> status() async {
    await _freshLeft();
    final failed = await kv.get(_kFailed);
    final last = await kv.get(_kLast);
    ({DateTime at, String until})? lastResign;
    if (last != null) {
      final j = jsonDecode(last) as Map<String, dynamic>;
      lastResign = (at: DateTime.parse(j['at'] as String), until: j['until'] as String? ?? '');
    }
    return ResignStatus(
      secondsLeft: int.tryParse(await kv.get(_kLeft) ?? ''),
      checkedAt: DateTime.tryParse(await kv.get(_kLeftAt) ?? ''),
      lastResign: lastResign,
      failed: failed == null || failed.isEmpty ? null : failed,
      onMain: await _onMain(),
      repo: repo,
    );
  }

  Future<void> _log(String s) {
    final t = now();
    String two(int n) => n.toString().padLeft(2, '0');
    return _append('${t.year}-${two(t.month)}-${two(t.day)} ${two(t.hour)}:${two(t.minute)}:${two(t.second)} $s\n');
  }

  Future<void> _append(String s) async {
    if (s.isEmpty) return;
    log.parent.createSync(recursive: true);
    await log.writeAsString(s.endsWith('\n') ? s : '$s\n', mode: FileMode.append);
  }
}

/// The checkout Hearth was installed from (written by `tool/install_mac_app.sh`), or null.
String? hearthRepo({String? home}) {
  try {
    final f = File('${home ?? Platform.environment['HOME']}/.config/personal-dashboard/hearth-repo');
    if (!f.existsSync()) return null;
    final p = f.readAsStringSync().trim();
    return p.isEmpty ? null : p;
  } catch (_) {
    // Read before the window opens: an unreadable file must never stop Hearth.
    return null;
  }
}
