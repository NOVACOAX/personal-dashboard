import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';

/// Something the Mac side tells Dart: `wake` (the Mac woke from sleep), `url` (a widget's `homewidget://` link) or
/// `notification` (a tap on one of Hearth's notifications, in [tap]).
class MacEvent {
  const MacEvent(this.kind, [this.url, this.tap]);
  final String kind;
  final Uri? url;
  final NotificationTap? tap;
}

/// A button on a notification: [id] comes back in [NotificationTap.buttonId] when it is pressed.
class NotifyButton {
  const NotifyButton(this.id, this.label);
  final String id;
  final String label;
}

/// A tap on notification [id]: on button [buttonId], or on the body when that is null.
class NotificationTap {
  const NotificationTap(this.id, [this.buttonId]);
  final String id;
  final String? buttonId;
}

/// Hearth's own channel to its Swift side on the Mac (`pd/mac`, macos/Runner/MacChannel.swift): the login item, the
/// window and Dock icon, the widgets' shared data, and the Screen Time helper's launch agent.
class MacChannel {
  MacChannel() {
    _channel.setMethodCallHandler((call) async {
      switch (call.method) {
        case 'wake':
          _events.add(const MacEvent('wake'));
        case 'url':
          _events.add(MacEvent('url', Uri.tryParse(call.arguments as String? ?? '')));
        case 'notification':
          final a = (call.arguments as Map?) ?? const {};
          final id = a['id'] as String?;
          if (id != null) _events.add(MacEvent('notification', null, NotificationTap(id, a['buttonId'] as String?)));
      }
      return null;
    });
  }

  static const _channel = MethodChannel('pd/mac');
  final _events = StreamController<MacEvent>.broadcast();

  Stream<MacEvent> get events => _events.stream;

  /// The widget links that arrive while Hearth runs (the timer's Stop).
  Stream<Uri?> get urls => events.where((e) => e.kind == 'url').map((e) => e.url);

  /// The widget link that started Hearth, once.
  Future<Uri?> initialUrl() async {
    final s = await _channel.invokeMethod<String>('initialUrl');
    return s == null ? null : Uri.tryParse(s);
  }

  /// Makes Hearth a login item. The answer is `SMAppService.mainApp`'s status: `enabled`, `requiresApproval`, ….
  Future<String> registerLoginItem() async => await _channel.invokeMethod<String>('registerLoginItem') ?? 'unknown';

  /// Brings the window to the front with its Dock icon.
  Future<void> showWindow() => _channel.invokeMethod<void>('showWindow');

  /// Something needs the user (a failed re-sign, Full Disk Access off): the window comes up on Settings › Sync, where
  /// that card is. No notification (stage 3).
  Future<void> showSync() async {
    _events.add(const MacEvent('sync'));
    await showWindow();
  }

  /// Writes the values the desktop widgets show into the App Group's shared defaults.
  Future<void> writeWidgetData(Map<String, Object> data) => _channel.invokeMethod<void>('writeWidgetData', data);
  Future<void> reloadWidgets() => _channel.invokeMethod<void>('reloadWidgets');

  /// The Screen Time helper's launch agent: `enabled`, `requiresApproval`, `notRegistered` or `notFound`.
  Future<String> helperStatus() async => await _channel.invokeMethod<String>('helperStatus') ?? 'unknown';
  Future<String> registerHelper() async => await _channel.invokeMethod<String>('registerHelper') ?? 'unknown';

  /// Opens Privacy & Security › Full Disk Access and shows Hearth.app in Finder, to drag in or pick.
  Future<void> openFullDiskAccess() => _channel.invokeMethod<void>('openFullDiskAccess');

  /// The App Group container the Mac widgets share with Hearth (`<team id>.app.hearth.dashboard`).
  Future<Directory?> appGroupDir() async {
    final p = await _channel.invokeMethod<String>('appGroupPath');
    return p == null ? null : Directory(p);
  }

  /// Opens a web page (the dashboard) or a file (a log, in Console) the Mac's usual way.
  Future<void> openUrl(Uri url) => _channel.invokeMethod<void>('openUrl', url.toString());

  /// Seconds since the last keyboard or mouse input (IOHIDSystem's HIDIdleTime).
  Future<int> idleSeconds() async => await _channel.invokeMethod<int>('idleSeconds') ?? 0;

  /// Whether another app (not Hearth: its reader keeps the display on too) holds a "keep the display awake"
  /// assertion, which is how video players stop the screen sleeping (spec §5.3).
  Future<bool> videoPlaying() async => await _channel.invokeMethod<bool>('videoPlaying') ?? false;

  /// Whether Hearth may show notifications: `authorized`, `denied` or `notDetermined`. With [ask] (the default)
  /// macOS asks the user the first time; without it the answer is only read.
  Future<String> notifyAuth({bool ask = true}) async =>
      await _channel.invokeMethod<String>('notifyAuth', {'ask': ask}) ?? 'notDetermined';

  /// Dart now listens for `notification` events: Swift sends the taps it held (one that launched Hearth) and every
  /// later one at once, whether or not the window and its widgets exist.
  Future<void> notificationsReady() => _channel.invokeMethod<void>('notificationsReady');

  /// Shows a notification. A tap comes back as a `notification` event; a body tap with [clickUrl] also opens it.
  Future<void> notify({
    required String id,
    required String title,
    required String body,
    List<NotifyButton> buttons = const [],
    String? clickUrl,
  }) =>
      _channel.invokeMethod<void>('notify', {
        'id': id,
        'title': title,
        'body': body,
        'buttons': [for (final b in buttons) {'id': b.id, 'label': b.label}],
        'clickUrl': clickUrl,
      });

  /// Removes these notifications, shown or still pending.
  Future<void> withdraw(List<String> ids) => _channel.invokeMethod<void>('withdraw', ids);
}
