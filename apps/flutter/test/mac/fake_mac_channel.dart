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
}
