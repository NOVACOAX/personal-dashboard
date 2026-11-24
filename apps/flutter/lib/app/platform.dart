import 'dart:io';

/// Which phone the app runs on. Screens and collectors switch on this, never on `Platform` directly, so tests can
/// draw the iPhone's screens on any machine.
enum AppPlatform {
  android,
  ios;

  bool get isIos => this == AppPlatform.ios;
}

/// The phone this build is running on.
AppPlatform get hostPlatform => Platform.isIOS ? AppPlatform.ios : AppPlatform.android;
