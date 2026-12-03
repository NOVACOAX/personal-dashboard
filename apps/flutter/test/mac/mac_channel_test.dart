import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/mac/mac_channel.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('pd/mac');
  final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  final calls = <MethodCall>[];

  setUp(() {
    calls.clear();
    messenger.setMockMethodCallHandler(channel, (call) async {
      calls.add(call);
      return switch (call.method) {
        'idleSeconds' => 42,
        'videoPlaying' => true,
        'notifyAuth' => 'denied',
        _ => null,
      };
    });
  });
  tearDown(() => messenger.setMockMethodCallHandler(channel, null));

  test('notify sends id, title, body, buttons and clickUrl; a notification call from Swift becomes a NotificationTap event',
      () async {
    final mac = MacChannel();
    await mac.notify(
      id: 'n1',
      title: 'Water',
      body: '2 of 8 glasses.',
      buttons: const [NotifyButton('a0', '+1 glass'), NotifyButton('a1', 'Snooze 30 min')],
      clickUrl: 'https://dash.example/habits',
    );
    expect(calls.single.method, 'notify');
    expect(calls.single.arguments, {
      'id': 'n1',
      'title': 'Water',
      'body': '2 of 8 glasses.',
      'buttons': [
        {'id': 'a0', 'label': '+1 glass'},
        {'id': 'a1', 'label': 'Snooze 30 min'},
      ],
      'clickUrl': 'https://dash.example/habits',
    });

    final events = <MacEvent>[];
    final sub = mac.events.listen(events.add);
    Future<void> fromSwift(Object args) => messenger.handlePlatformMessage(
        'pd/mac', const StandardMethodCodec().encodeMethodCall(MethodCall('notification', args)), (_) {});
    await fromSwift({'id': 'n1', 'buttonId': 'a1'});
    await fromSwift({'id': 'n1'});
    await Future<void>.delayed(Duration.zero);
    expect(events.map((e) => e.kind), ['notification', 'notification']);
    expect(events[0].tap!.id, 'n1');
    expect(events[0].tap!.buttonId, 'a1');
    expect(events[1].tap!.buttonId, isNull);
    await sub.cancel();
  });

  test('idle seconds, video, auth and withdraw go over the channel', () async {
    final mac = MacChannel();
    expect(await mac.idleSeconds(), 42);
    expect(await mac.videoPlaying(), isTrue);
    expect(await mac.notifyAuth(), 'denied');
    expect(calls.last.arguments, {'ask': true});
    await mac.notifyAuth(ask: false);
    expect(calls.last.arguments, {'ask': false});
    await mac.notificationsReady();
    expect(calls.last.method, 'notificationsReady');
    await mac.withdraw(['n1', 'eye-1']);
    expect(calls.last.method, 'withdraw');
    expect(calls.last.arguments, ['n1', 'eye-1']);
  });
}
