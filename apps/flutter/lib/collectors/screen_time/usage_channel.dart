import 'package:flutter/services.dart';

/// One Android usage event (`UsageEvents.Event`), only the types the sessionizer uses.
class UsageEvent {
  const UsageEvent({required this.pkg, required this.type, required this.ts});

  final String pkg;
  final int type;
  final DateTime ts;

  static const activityResumed = 1;
  static const activityPaused = 2;
  static const screenNonInteractive = 16;
  static const deviceShutdown = 26;
}

/// What the screen-time collector needs from Android (fakeable in tests).
abstract class UsageSource {
  Future<bool> hasAccess();
  Future<void> openAccessSettings();
  Future<List<UsageEvent>> queryEvents(DateTime start, DateTime end);

  /// The launcher's package: time on the home screen isn't app time.
  Future<String?> homePackage();
  Future<Map<String, String>> labels(List<String> pkgs);

  /// The app's icon as a PNG of at most 96 px, or null.
  Future<Uint8List?> iconPng(String pkg);
}

/// The `pd/usage` method channel (Kotlin `UsageChannel`, in the `pd_native` plugin).
class UsageChannel implements UsageSource {
  const UsageChannel();
  static const _c = MethodChannel('pd/usage');

  @override
  Future<bool> hasAccess() async => (await _c.invokeMethod<bool>('hasAccess')) ?? false;

  @override
  Future<void> openAccessSettings() => _c.invokeMethod<void>('openAccessSettings');

  @override
  Future<List<UsageEvent>> queryEvents(DateTime start, DateTime end) async {
    final raw = await _c.invokeListMethod<Map<Object?, Object?>>('queryEvents', {'startMs': start.millisecondsSinceEpoch, 'endMs': end.millisecondsSinceEpoch});
    return [
      for (final e in raw ?? const <Map<Object?, Object?>>[])
        UsageEvent(pkg: e['pkg']! as String, type: e['type']! as int, ts: DateTime.fromMillisecondsSinceEpoch(e['ts']! as int, isUtc: true)),
    ];
  }

  @override
  Future<String?> homePackage() => _c.invokeMethod<String>('homePackage');

  @override
  Future<Map<String, String>> labels(List<String> pkgs) async =>
      (await _c.invokeMapMethod<String, String>('labels', {'pkgs': pkgs})) ?? const {};

  @override
  Future<Uint8List?> iconPng(String pkg) => _c.invokeMethod<Uint8List>('iconPng', {'pkg': pkg});
}
