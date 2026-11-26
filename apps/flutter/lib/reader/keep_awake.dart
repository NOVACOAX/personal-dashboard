import 'package:flutter/services.dart';

/// The screen stays on while a book is open (Android, iPhone and Mac, through Hearth's `pd/screen` channel).
class KeepAwake {
  static const _c = MethodChannel('pd/screen');

  static Future<void> set(bool on) async {
    try {
      await _c.invokeMethod<bool>('keepOn', {'on': on});
    } on Object {
      // No native side (tests, an old build): the screen may sleep, nothing else changes.
    }
  }
}
