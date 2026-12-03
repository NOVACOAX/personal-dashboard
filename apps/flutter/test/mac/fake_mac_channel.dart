import 'dart:async';
import 'dart:io';

import 'package:personal_dashboard/mac/mac_channel.dart';

/// Records what Dart asked the Mac side to do, and lets a test send the Mac's events.
class FakeMacChannel implements MacChannel {
  final _events = StreamController<MacEvent>.broadcast();
  final calls = <String>[];
  final widgetData = <String, Object>{};
  String helper = 'enabled';
  String loginItem = 'enabled';
  Uri? launchUrl;

  void send(MacEvent e) => _events.add(e);

  @override
  Stream<MacEvent> get events => _events.stream;
  @override
  Stream<Uri?> get urls => events.where((e) => e.kind == 'url').map((e) => e.url);
  @override
  Future<Uri?> initialUrl() async {
    final u = launchUrl;
    launchUrl = null;
    return u;
  }

  @override
  Future<String> registerLoginItem() async {
    calls.add('registerLoginItem');
    return loginItem;
  }

  @override
  Future<void> showWindow() async => calls.add('showWindow');
  @override
  Future<void> showSync() async {
    calls.add('showSync');
    _events.add(const MacEvent('sync'));
  }
  @override
  Future<void> writeWidgetData(Map<String, Object> data) async {
    calls.add('writeWidgetData');
    widgetData.addAll(data);
  }

  @override
  Future<void> reloadWidgets() async => calls.add('reloadWidgets');
  @override
  Future<String> helperStatus() async => helper;
  @override
  Future<String> registerHelper() async {
    calls.add('registerHelper');
    return helper = 'enabled';
  }

  @override
  Future<void> openFullDiskAccess() async => calls.add('openFullDiskAccess');
  Directory? group;
  @override
  Future<Directory?> appGroupDir() async => group;
  @override
  Future<void> openUrl(Uri url) async => calls.add('openUrl $url');

  int idle = 0;
  bool video = false;
  String auth = 'authorized';
  final shown = <({String id, String title, String body, List<NotifyButton> buttons, String? clickUrl})>[];
  final withdrawn = <String>[];

  @override
  Future<int> idleSeconds() async => idle;
  @override
  Future<bool> videoPlaying() async => video;
  int authAsks = 0;
  @override
  Future<String> notifyAuth({bool ask = true}) async {
    if (ask) authAsks++;
    return auth;
  }

  @override
  Future<void> notificationsReady() async => calls.add('notificationsReady');
  @override
  Future<void> notify({
    required String id,
    required String title,
    required String body,
    List<NotifyButton> buttons = const [],
    String? clickUrl,
  }) async =>
      shown.add((id: id, title: title, body: body, buttons: buttons, clickUrl: clickUrl));
  @override
  Future<void> withdraw(List<String> ids) async => withdrawn.addAll(ids);

  /// A tap on a notification, as Swift would send it.
  void tap(String id, [String? buttonId]) => send(MacEvent('notification', null, NotificationTap(id, buttonId)));
}
