import 'dart:convert';
import 'dart:io';

import '../core/kv.dart';
import 'mac_channel.dart';
import 'mac_runtime.dart';
import 'shell.dart';

/// An iPhone app Hearth keeps signed. Both go through `tool/ios_resign.sh`.
enum ResignApp {
  hearth('Hearth', [], 'resign.'),

  /// Chirp Journal, with its own checkout in `~/.config/personal-dashboard/chirp-repo`.
  chirp('Chirp', ['--app', 'chirp'], 'resign.chirp.');

  const ResignApp(this.label, this.args, this.keys);
  final String label;

  /// What tells the script which app.
  final List<String> args;

  /// The start of the app's keys in the store.
  final String keys;
}

/// The apps this Mac re-signs: Hearth, and Chirp when its checkout is recorded.
List<ResignApp> resignApps({String? home}) => [ResignApp.hearth, if (_recorded('chirp-repo', home) != null) ResignApp.chirp];

/// One re-sign at a time, whichever app: two Xcode builds and installs side by side only slow each other down.
class ScriptLock {
  Future<void> _last = Future.value();

  Future<void> run(Future<void> Function() job) {
    final mine = _last.then((_) => job());
    _last = mine.catchError((_) {});
    return mine;
  }
}

/// What an app's "iPhone signature" card shows.
class ResignStatus {
  const ResignStatus({required this.secondsLeft, required this.checkedAt, required this.lastResign, required this.failed, required this.onMain, required this.repo});

  /// What is left of the installed app's signature, as of the last check (`ios_resign.sh --check`).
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
/// main checkout it removes Hearth Re-sign. One job per [ResignApp].
class ResignJob implements MacJob {
  ResignJob({this.app = ResignApp.hearth, ScriptLock? lock, required this.shell, required this.kv, required this.now, required this.channel, required this.repo, String? home})
      : home = home ?? Platform.environment['HOME'] ?? '',
        _lock = lock ?? ScriptLock();

  final ResignApp app;

  /// Shared by every app's job.
  final ScriptLock _lock;
  final Shell shell;
  final KeyValueStore kv;
  final DateTime Function() now;
  final MacChannel channel;
  final String? repo;
  final String home;

  static const threshold = 259200; // 3 days
  String get _kChecked => '${app.keys}lastCheckAt';
  String get _kLeft => '${app.keys}secondsLeft';
  String get _kLeftAt => '${app.keys}secondsLeftAt';
  String get _kFailed => '${app.keys}failed';
  String get _kLast => '${app.keys}last';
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
    if (app == ResignApp.hearth) await _handOver(onMain);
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
      await kv.set(_kFailed, "${app.label}'s signature couldn't be checked: is $repo still there?");
      await channel.showSync();
      return;
    }
    if (left <= threshold && onMain) await _resign(force: false);
  }

  /// Hearth's own part, before the daily check: taking over from Hearth Re-sign, and saying when nobody re-signs.
  Future<void> _handOver(bool onMain) async {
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
  }

  /// Seconds left on the iPhone app's signature, or null when the script failed.
  Future<int?> _check({bool daily = false, bool onMain = true}) async {
    final check = await shell.run(_script, [...app.args, '--check'], env: _env);
    final left = int.tryParse(check.out.trim().split('\n').last.trim());
    if (check.code != 0 || left == null) {
      await _log('${app.label} check failed: ${check.out.trim()}');
      return null;
    }
    await _saveLeft(left);
    if (daily) await _log('daily check: ${left ~/ 3600} hours left on ${app.label}${onMain ? '' : ' (built from a branch: only checking)'}');
    return left;
  }

  /// Re-sign now, with a fresh 7 days (the card's Re-sign now and Retry).
  Future<void> resignNow() => _resign(force: true);

  Future<void> _resign({required bool force}) => _running ??= () async {
        try {
          await _lock.run(() => _resignOnce(force: force));
        } finally {
          _running = null;
        }
      }();

  Future<void> _resignOnce({required bool force}) async {
    await _noticeInstall();
    await _log('re-signing ${app.label} ${force ? '--force' : '(due)'}');
    final r = await shell.run(_script, [...app.args, if (force) '--force'], env: _env);
    await _append(r.out);
    final lines = r.out.split('\n').map((l) => l.trim()).where((l) => l.isNotEmpty).toList();
    if (r.code == 0) {
      final until = RegExp(r'works until (.+)$').firstMatch(lines.lastWhere((l) => l.contains('works until'), orElse: () => ''))?.group(1) ?? '';
      await kv.set(_kLast, jsonEncode({'at': now().toIso8601String(), 'until': until.replaceAll(' (UTC).', '').replaceAll(' (UTC)', '')}));
      await kv.set(_kFailed, '');
      if (app == ResignApp.hearth) await kv.set(_kOffWarned, '');
      await _log('${app.label} done');
      final check = await shell.run(_script, [...app.args, '--check'], env: _env);
      final left = int.tryParse(check.out.trim().split('\n').last.trim());
      if (left != null) await _saveLeft(left);
      return;
    }
    await kv.set(_kFailed, lines.isEmpty ? 'The re-sign script failed' : lines.last);
    await _log('${app.label} failed');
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
    final check = await shell.run(_script, [...app.args, '--check'], env: _env);
    final left = int.tryParse(check.out.trim().split('\n').last.trim());
    if (check.code == 0 && left != null) await _saveLeft(left);
  }

  /// A re-sign done outside Hearth (the script run by hand): the script records each install in `signed-until-<app>`.
  /// One newer than the last re-sign known here is the news: it gives the days left and ends an earlier failure.
  Future<void> _noticeInstall() async {
    final DateTime at;
    final int? until;
    try {
      final f = File('$home/.config/personal-dashboard/signed-until-${app.name}');
      if (!f.existsSync()) return;
      at = f.lastModifiedSync();
      until = int.tryParse(f.readAsStringSync().trim());
    } on FileSystemException {
      return;
    }
    if (until == null) return;
    final last = await kv.get(_kLast);
    if (last != null && !at.isAfter(DateTime.parse((jsonDecode(last) as Map<String, dynamic>)['at'] as String))) return;
    final end = DateTime.fromMillisecondsSinceEpoch(until * 1000, isUtc: true);
    await kv.set(_kLast, jsonEncode({'at': at.toIso8601String(), 'until': end.toIso8601String()}));
    await kv.set(_kFailed, '');
    await _saveLeft(end.difference(now()).inSeconds);
  }

  Future<ResignStatus> status() async {
    await _noticeInstall();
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
String? hearthRepo({String? home}) => _recorded('hearth-repo', home);

/// A path kept in `~/.config/personal-dashboard/`, or null.
String? _recorded(String name, String? home) {
  try {
    final f = File('${home ?? Platform.environment['HOME']}/.config/personal-dashboard/$name');
    if (!f.existsSync()) return null;
    final p = f.readAsStringSync().trim();
    return p.isEmpty ? null : p;
  } catch (_) {
    // Read before the window opens: an unreadable file must never stop Hearth.
    return null;
  }
}
