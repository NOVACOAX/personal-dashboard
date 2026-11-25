import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:uuid/uuid.dart';

/// How this install reaches the dashboard. The token is a secret: kept in secure storage, never logged or shown.
class Config {
  const Config({required this.urls, required this.token, required this.deviceName, required this.installId});

  final List<Uri> urls;
  final String token;

  /// The device token's name on the dashboard ("android").
  final String deviceName;

  /// This install's own id (UUID v4, made once at the first setup and kept across re-setups). The dashboard keys
  /// this phone's screen time and health data by it.
  final String installId;

  Config withUrls(List<Uri> urls) => Config(urls: urls, token: token, deviceName: deviceName, installId: installId);
}

class ConfigStore {
  /// On the iPhone the token must be readable while the phone is locked: the background sync, HealthKit's
  /// background delivery and the Shortcuts action all run then. (Android ignores the iOS options.)
  /// On the Mac it goes in the login keychain: Hearth has no provisioning profile there, and the data protection
  /// keychain refuses an app without one (docs/handoff-mac-test.md).
  ConfigStore({FlutterSecureStorage? storage})
      : _s = storage ??
            const FlutterSecureStorage(
              iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock_this_device),
              mOptions: MacOsOptions(usesDataProtectionKeychain: false),
            );

  final FlutterSecureStorage _s;
  static const _kConfig = 'config';
  static const _kInstall = 'installId';

  Future<Config?> load() async {
    final raw = await _s.read(key: _kConfig);
    final install = await _s.read(key: _kInstall);
    if (raw == null || install == null) return null;
    final j = jsonDecode(raw) as Map<String, dynamic>;
    return Config(
      urls: (j['urls'] as List).map((u) => Uri.parse(u as String)).toList(),
      token: j['token'] as String,
      deviceName: j['deviceName'] as String,
      installId: install,
    );
  }

  /// The install id, made on first use.
  Future<String> installId() async {
    final existing = await _s.read(key: _kInstall);
    if (existing != null) return existing;
    final id = const Uuid().v4();
    await _s.write(key: _kInstall, value: id);
    return id;
  }

  Future<void> save(Config c) => _s.write(
        key: _kConfig,
        value: jsonEncode({'urls': c.urls.map((u) => u.toString()).toList(), 'token': c.token, 'deviceName': c.deviceName}),
      );

  /// Forget the dashboard (the install id stays, so a re-setup keeps the same device).
  Future<void> clear() => _s.delete(key: _kConfig);
}
