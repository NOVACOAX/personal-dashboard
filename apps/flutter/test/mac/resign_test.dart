import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/features/status/resign_card.dart';
import 'package:personal_dashboard/mac/resign.dart';
import 'package:personal_dashboard/mac/shell.dart';

import 'fake_mac_channel.dart';

/// Answers the re-sign script and git like the real ones.
class ResignShell implements Shell {
  ResignShell({this.secondsLeft = 6 * 86400, this.branch = 'main'});
  int secondsLeft;
  String branch;
  var resignFails = false;
  var checkFails = false;
  final calls = <String>[];
  Future<void>? hold;

  int count(String s) => calls.where((c) => c.contains(s)).length;

  @override
  Future<({int code, String out})> run(String exe, List<String> args, {Map<String, String>? env}) async {
    final line = [exe, ...args].join(' ');
    calls.add(line);
    if (exe.endsWith('git')) return (code: 0, out: '$branch\n');
    if (exe.endsWith('id')) return (code: 0, out: '501\n');
    if (exe.endsWith('launchctl')) return (code: 0, out: '');
    if (args.contains('--check')) return checkFails ? (code: 127, out: 'sh: ios_resign.sh: No such file or directory\n') : (code: 0, out: '$secondsLeft\n');
    if (hold != null) await hold;
    if (resignFails) return (code: 1, out: 'No iPhone reachable: unlock it and plug it in, or join the Mac\'s Wi-Fi, then run this again.\n');
    return (code: 0, out: 'building…\nHearth re-signed. It works until 2026-12-02T20:00:00Z (UTC).\n');
  }
}

void main() {
  late Directory home;
  late MemoryKv kv;
  late FakeMacChannel channel;
  late DateTime now;
  late ResignShell shell;

  final lock = ScriptLock();
  ResignJob job({String? repo = '/repo', ResignApp app = ResignApp.hearth}) =>
      ResignJob(app: app, lock: lock, shell: shell, kv: kv, now: () => now, channel: channel, repo: repo, home: home.path);

  setUp(() {
    home = Directory.systemTemp.createTempSync('hearth-home');
    kv = MemoryKv();
    channel = FakeMacChannel();
    shell = ResignShell();
    now = DateTime(2026, 11, 25, 19, 59);
    for (final p in ['Library/LaunchAgents/app.hearth.hearth-resign.plist', 'Applications/Hearth Re-sign.app/Contents/Info.plist']) {
      File('${home.path}/$p')
        ..createSync(recursive: true)
        ..writeAsStringSync('x');
    }
  });
  tearDown(() => home.deleteSync(recursive: true));

  test('the daily check: nothing at 19:59, one at 20:00, none again at 20:05', () async {
    await kv.set('resign.movedOver', 'yes'); // only the daily timing here
    final j = job();
    await j.step();
    expect(shell.count('--check'), 0);
    now = DateTime(2026, 11, 25, 20, 0);
    await j.step();
    expect(shell.count('--check'), 1);
    now = DateTime(2026, 11, 25, 20, 5);
    await j.step();
    expect(shell.count('--check'), 1);
  });

  test('started at 08:00 after a missed 20:00, it checks once at once', () async {
    await kv.set('resign.movedOver', 'yes'); // only the daily timing here
    final j = job();
    now = DateTime(2026, 11, 24, 20, 0);
    await j.step(); // first run ever: just starts counting
    await j.step();
    now = DateTime(2026, 11, 26, 8, 0); // the Mac slept through 25 Nov 20:00
    final later = job();
    await later.step();
    await later.step();
    expect(shell.count('--check'), 1);
  });

  test('4 days left: no re-sign; 3 days: one re-sign', () async {
    final j = job();
    await j.step();
    shell.secondsLeft = 4 * 86400;
    now = DateTime(2026, 11, 25, 20, 0);
    await j.step();
    expect(shell.count('ios_resign.sh') - shell.count('--check'), 0);
    shell.secondsLeft = 3 * 86400;
    now = DateTime(2026, 11, 26, 20, 0);
    await j.step();
    expect(shell.calls.where((c) => c.endsWith('ios_resign.sh')), hasLength(1));
    final log = File('${home.path}/Library/Logs/Hearth Re-sign.log').readAsStringSync();
    expect(log, contains('works until 2026-12-02T20:00:00Z'));
  });

  test('a failing re-sign brings the window up once with the reason, and Retry runs it again', () async {
    final j = job();
    await j.step();
    shell
      ..secondsLeft = 2 * 86400
      ..resignFails = true;
    now = DateTime(2026, 11, 25, 20, 0);
    await j.step();
    expect(channel.calls.where((c) => c == 'showSync'), hasLength(1));
    final s = await j.status();
    expect(s.failed, contains('No iPhone reachable'));
    shell.resignFails = false;
    await j.resignNow();
    expect(shell.calls.where((c) => c.endsWith('ios_resign.sh --force')), hasLength(1));
    expect((await j.status()).failed, isNull);
  });

  test('a re-sign run by hand after a failure clears it, and a later failure still shows', () async {
    shell.resignFails = true;
    final j = job();
    await j.resignNow();
    expect((await j.status()).failed, isNotNull);

    // tool/ios_resign.sh in a terminal: it records when the installed app's signature ends.
    final installed = now.add(const Duration(minutes: 10));
    final until = installed.add(const Duration(days: 7));
    now = installed.add(const Duration(minutes: 1));
    File('${home.path}/.config/personal-dashboard/signed-until-hearth')
      ..createSync(recursive: true)
      ..writeAsStringSync('${until.millisecondsSinceEpoch ~/ 1000}\n')
      ..setLastModifiedSync(installed);
    final s = await j.status();
    expect(s.failed, isNull);
    expect(s.lastResign!.at, installed);
    expect(s.checkedAt!.add(Duration(seconds: s.secondsLeft!)), until);

    await j.resignNow();
    expect((await j.status()).failed, contains('No iPhone reachable'));
  });

  test('built from a branch: it only checks, never re-signs or removes Hearth Re-sign', () async {
    shell
      ..branch = 'claude/stage2-build4-mac'
      ..secondsLeft = 86400;
    final j = job();
    await j.step();
    now = DateTime(2026, 11, 25, 20, 0);
    await j.step();
    expect(shell.count('--check'), 1);
    expect(shell.calls.where((c) => c.endsWith('ios_resign.sh')), isEmpty);
    expect(shell.count('bootout'), 0);
    expect(File('${home.path}/Library/LaunchAgents/app.hearth.hearth-resign.plist').existsSync(), isTrue);
    expect((await j.status()).onMain, isFalse);
  });

  test('on main, the first tick checks at once and removes Hearth Re-sign (not at 20:00, when its own job runs), once', () async {
    final j = job();
    now = DateTime(2026, 11, 25, 9, 0);
    await j.step();
    expect(shell.calls.where((c) => c.contains('bootout')), ['/bin/launchctl bootout gui/501/app.hearth.hearth-resign']);
    expect(File('${home.path}/Library/LaunchAgents/app.hearth.hearth-resign.plist').existsSync(), isFalse);
    expect(Directory('${home.path}/Applications/Hearth Re-sign.app').existsSync(), isFalse);
    now = DateTime(2026, 11, 26, 20, 0);
    await j.step();
    expect(shell.count('bootout'), 1);
  });

  test('a re-sign already running is joined, never started twice', () async {
    final j = job();
    await j.step();
    shell.secondsLeft = 2 * 86400;
    now = DateTime(2026, 11, 25, 20, 0);
    await Future.wait([j.step(), j.resignNow(), j.resignNow()]);
    expect(shell.calls.where((c) => c.endsWith('ios_resign.sh') || c.endsWith('ios_resign.sh --force')), hasLength(1));
  });

  test('after the move-over, a Hearth installed from a branch says the automatic re-sign is off and shows Sync once', () async {
    final j = job();
    await j.step(); // on main: Hearth Re-sign removed
    shell.branch = 'claude/next-build';
    final branch = job();
    now = DateTime(2026, 11, 25, 20, 0);
    await branch.step();
    now = DateTime(2026, 11, 26, 20, 0);
    await branch.step();
    final s = await branch.status();
    expect(s.failed, contains('Automatic re-sign is off'));
    expect(channel.calls.where((c) => c == 'showSync'), hasLength(1));
  });

  test('a missing re-sign script is a failure, not just a log line', () async {
    shell.checkFails = true;
    final j = job();
    await j.step();
    now = DateTime(2026, 11, 25, 20, 0);
    await j.step();
    expect((await j.status()).failed, isNotNull);
    expect(channel.calls, contains('showSync'));
  });

  test('the checkout file that cannot be read means no checkout, not a crash', () {
    final f = File('${home.path}/.config/personal-dashboard/hearth-repo')
      ..createSync(recursive: true)
      ..writeAsStringSync('/repo');
    Process.runSync('chmod', ['000', f.path]);
    expect(hearthRepo(home: home.path), isNull);
    Process.runSync('chmod', ['600', f.path]);
  });

  group('Chirp', () {
    test('has its own check, days left and failure, and leaves Hearth alone', () async {
      await kv.set('resign.movedOver', 'yes');
      final hearth = job(), chirp = job(app: ResignApp.chirp);
      await hearth.step();
      await chirp.step();
      shell
        ..secondsLeft = 2 * 86400
        ..resignFails = true;
      now = DateTime(2026, 11, 25, 20, 0);
      await chirp.step();
      expect(shell.calls.where((c) => c.endsWith('ios_resign.sh --app chirp')), hasLength(1));
      expect(shell.calls.where((c) => c.endsWith('ios_resign.sh')), isEmpty);
      expect((await chirp.status()).failed, contains('No iPhone reachable'));
      expect((await hearth.status()).failed, isNull);
      shell.resignFails = false;
      await chirp.resignNow();
      expect(shell.calls.where((c) => c.endsWith('ios_resign.sh --app chirp --force')), hasLength(1));
      expect((await chirp.status()).lastResign, isNotNull);
      expect((await hearth.status()).lastResign, isNull);
    });

    test('never removes Hearth Re-sign: that is Hearth\'s own move-over', () async {
      await job(app: ResignApp.chirp).step();
      expect(shell.count('bootout'), 0);
      expect(Directory('${home.path}/Applications/Hearth Re-sign.app').existsSync(), isTrue);
    });

    test('waits for Hearth\'s re-sign instead of building beside it', () async {
      final hold = Completer<void>();
      shell.hold = hold.future;
      final a = job().resignNow();
      final b = job(app: ResignApp.chirp).resignNow();
      await pumpEventQueue();
      expect(shell.calls.where((c) => c.endsWith('--force')), hasLength(1));
      hold.complete();
      await Future.wait([a, b]);
      expect(shell.calls.where((c) => c.endsWith('--force')), ['/repo/apps/flutter/tool/ios_resign.sh --force', '/repo/apps/flutter/tool/ios_resign.sh --app chirp --force']);
    });

    test('only with its checkout on this Mac', () {
      expect(resignApps(home: home.path), [ResignApp.hearth]);
      File('${home.path}/.config/personal-dashboard/chirp-repo')
        ..createSync(recursive: true)
        ..writeAsStringSync('/chirp\n');
      expect(resignApps(home: home.path), [ResignApp.hearth, ResignApp.chirp]);
    });
  });

  testWidgets('the card says when Hearth was built from a branch', (t) async {
    final s = ResignStatus(secondsLeft: 6 * 86400, checkedAt: DateTime(2026, 11, 25, 20), lastResign: null, failed: null, onMain: false, repo: '/repo');
    await t.pumpWidget(MaterialApp(home: Scaffold(body: ResignCard(app: ResignApp.hearth, status: s, now: DateTime(2026, 11, 25, 21), onResign: () {}, onShowLog: () {}))));
    expect(find.text('Hearth was built from a branch: re-signing stays with Hearth Re-sign'), findsOneWidget);
    expect(find.text('6 days left'), findsOneWidget);
  });

  testWidgets('a failure shows the reason and Retry', (t) async {
    var retried = 0;
    final s = ResignStatus(secondsLeft: 2 * 86400, checkedAt: DateTime(2026, 11, 25, 20), lastResign: null, failed: 'No iPhone reachable', onMain: true, repo: '/repo');
    await t.pumpWidget(MaterialApp(home: Scaffold(body: ResignCard(app: ResignApp.hearth, status: s, now: DateTime(2026, 11, 25, 21), onResign: () => retried++, onShowLog: () {}))));
    expect(find.textContaining('No iPhone reachable'), findsOneWidget);
    await t.tap(find.text('Retry'));
    expect(retried, 1);
  });

  test('the card knows the days left before the first daily check', () async {
    final j = job();
    final s = await j.status();
    expect(s.secondsLeft, 6 * 86400);
    expect(shell.count('--check'), 1);
    await j.status();
    expect(shell.count('--check'), 1, reason: 'asked again only after an hour');
  });
}
