import 'dart:io';

/// Which device the app runs on. Screens and collectors switch on this, never on `Platform` directly, so tests can
/// draw the iPhone's and the Mac's screens on any machine.
enum AppPlatform {
  android,
  ios,
  macos;

  bool get isIos => this == AppPlatform.ios;
  bool get isMac => this == AppPlatform.macos;
}

/// The device this build is running on.
AppPlatform get hostPlatform => Platform.isIOS
    ? AppPlatform.ios
    : Platform.isMacOS
        ? AppPlatform.macos
        : AppPlatform.android;
