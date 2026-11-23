import 'package:flutter/material.dart';

import 'data_colors.dart';

/// The seed for the app's own surfaces when the wallpaper gives none (before Android 12, iOS, macOS): the
/// dashboard's indigo.
const seed = Color(0xFF4F46E5);

/// Material 3 theme. `dynamic` is the wallpaper scheme on Android 12+; data colours stay fixed either way.
ThemeData buildTheme(Brightness brightness, ColorScheme? dynamic) {
  final scheme = dynamic?.harmonized() ?? ColorScheme.fromSeed(seedColor: seed, brightness: brightness);
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    extensions: [brightness == Brightness.dark ? DataColors.dark : DataColors.light],
  );
}

extension on ColorScheme {
  /// Dynamic schemes from some launchers miss the newer surface roles; rebuilding from the primary fills them in.
  ColorScheme harmonized() => ColorScheme.fromSeed(seedColor: primary, brightness: brightness);
}
