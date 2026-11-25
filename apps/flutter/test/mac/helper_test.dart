import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/features/status/helper_card.dart';
import 'package:personal_dashboard/mac/helper.dart';
import 'package:personal_dashboard/mac/shell.dart';

import 'fake_mac_channel.dart';

class FakeShell implements Shell {
  final calls = <String>[];
  @override
  Future<({int code, String out})> run(String exe, List<String> args, {Map<String, String>? env}) async {
    calls.add([exe, ...args].join(' '));
    if (exe.endsWith('id')) return (code: 0, out: '501\n');
    return (code: 0, out: '');
  }
}

void main() {
  late Directory home;
  late HelperFiles files;
  late FakeShell shell;
  late FakeMacChannel channel;

  setUp(() {
    home = Directory.systemTemp.createTempSync('hearth-home');
    files = HelperFiles(home: home.path);
    shell = FakeShell();
    channel = FakeMacChannel();
    for (final f in [files.oldPlist, ...files.oldBinaries, files.env]) {
      f.parent.createSync(recursive: true);
      f.writeAsStringSync('x');
    }
    files.log.parent.createSync(recursive: true);
  });
  tearDown(() => home.deleteSync(recursive: true));

  void state(String label) {
    files.state.parent.createSync(recursive: true);
    files.state.writeAsStringSync('{"lastSuccess": 1795600000.5, "sentIcons": [], "lastSuccessLabel": "$label"}');
  }

  test('a success by the old agent leaves the old agent alone', () async {
    state('com.personal-dashboard.screentime');
    await HelperMoveOver(shell, files, channel).step();
    expect(shell.calls.where((c) => c.contains('bootout')), isEmpty);
    expect(files.oldPlist.existsSync(), isTrue);
  });

  test('a success by the new agent boots the old one out and deletes exactly its three files, once', () async {
    state('app.hearth.dashboard.screentime');
    await HelperMoveOver(shell, files, channel).step();
    expect(shell.calls.where((c) => c.contains('bootout')), ['/bin/launchctl bootout gui/501/com.personal-dashboard.screentime']);
    expect(files.oldPlist.existsSync(), isFalse);
    for (final b in files.oldBinaries) {
      expect(b.existsSync(), isFalse);
    }
    expect(files.env.existsSync(), isTrue, reason: 'helper.env stays');
    expect(files.state.existsSync(), isTrue, reason: 'the state stays');
    shell.calls.clear();
    await HelperMoveOver(shell, files, channel).step();
    expect(shell.calls.where((c) => c.contains('bootout')), isEmpty);
  });

  test('a helper that is not registered is registered', () async {
    channel.helper = 'notRegistered';
    await HelperMoveOver(shell, files, channel).step();
    expect(channel.calls, contains('registerHelper'));
  });

  test('a log ending with the Full Disk Access line means it is missing, and a later upload clears it', () async {
    files.log.writeAsStringSync('2026-11-25T10:00:00Z sent 12 sessions for Mac\n'
        '2026-11-25T10:10:00Z Full Disk Access is needed to read knowledgeC.db. Add the helper in System Settings › Privacy & Security › Full Disk Access: /x\n');
    var s = await readHelperStatus(files, channel);
    expect(s.fdaMissing, isTrue);
    files.log.writeAsStringSync('2026-11-25T10:20:00Z sent 3 sessions for Mac, iPhone\n', mode: FileMode.append);
    s = await readHelperStatus(files, channel);
    expect(s.fdaMissing, isFalse);
    expect(s.lastLine, contains('sent 3 sessions'));
  });

  test('Full Disk Access turning off brings the window up on the Sync screen, once', () async {
    final job = HelperMoveOver(shell, files, channel);
    files.log.writeAsStringSync('2026-11-25T10:10:00Z x Full Disk Access: /x\n');
    await job.step();
    await job.step();
    expect(channel.calls.where((c) => c == 'showSync'), hasLength(1));
  });

  testWidgets('waiting for approval, the card asks the user to allow it in Login Items', (t) async {
    const s = HelperStatus(agent: 'requiresApproval', lastSuccess: null, lastSuccessLabel: null, iphoneSyncedTo: null, fdaMissing: false, lastLine: null);
    await t.pumpWidget(MaterialApp(home: Scaffold(body: HelperCard(status: s, now: DateTime(2026, 11, 25, 14), onOpenSettings: () {}, onShowLog: () {}))));
    expect(find.textContaining('Login Items'), findsOneWidget);
  });

  testWidgets('with Full Disk Access off the card says so and offers Open Settings', (t) async {
    var opened = 0;
    const s = HelperStatus(agent: 'enabled', lastSuccess: null, lastSuccessLabel: null, iphoneSyncedTo: null, fdaMissing: true, lastLine: null);
    await t.pumpWidget(MaterialApp(home: Scaffold(body: HelperCard(status: s, now: DateTime(2026, 11, 25, 14), onOpenSettings: () => opened++, onShowLog: () {}))));
    expect(find.textContaining('Full Disk Access is off for Hearth'), findsOneWidget);
    await t.tap(find.text('Open Settings'));
    expect(opened, 1);
  });
}
