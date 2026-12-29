import 'package:flutter/material.dart';

/// Fixed data colours, copied from the dashboard's `dashboard/app/assets/css/tokens.css` (light and dark), so a
/// number looks the same on the web and the phone. They never follow the wallpaper (spec §7.5).
@immutable
class DataColors extends ThemeExtension<DataColors> {
  const DataColors({
    required this.coding,
    required this.music,
    required this.watch,
    required this.read,
    required this.workout,
    required this.screen,
    required this.doom,
    required this.water,
    required this.steps,
    required this.plant,
    required this.good,
    required this.bad,
    this.place = const Color(0xFF74820E),
    this.photo = const Color(0xFFD13A82),
    this.journal = const Color(0xFF8B5A3C),
  });

  final Color coding, music, watch, read, workout, screen, doom, water, steps, plant, good, bad;

  /// Home and away on the Mac's day strip (tokens.css --c-place).
  final Color place;

  /// Pink, the reader's fourth highlight colour (tokens.css --c-photo, as the web's highlights use it).
  final Color photo;

  /// Chirp Journal (tokens.css --c-journal): the Journaling habit.
  final Color journal;

  static const light = DataColors(
    coding: Color(0xFF3C55E4),
    music: Color(0xFF11895A),
    watch: Color(0xFF7A4FDF),
    read: Color(0xFFA77406),
    workout: Color(0xFFD4501F),
    screen: Color(0xFF5F6B86),
    doom: Color(0xFFD02A40),
    water: Color(0xFF1B7DCF),
    // Teal steps and leaf-green plants (approved for build 2, on the web too).
    steps: Color(0xFF00897B),
    plant: Color(0xFF3B8B2F),
    good: Color(0xFF13795B),
    bad: Color(0xFFC62828),
  );

  static const dark = DataColors(
    coding: Color(0xFF5F78FF),
    music: Color(0xFF2FCA86),
    watch: Color(0xFFA982FF),
    read: Color(0xFFEAB53E),
    workout: Color(0xFFFF7D55),
    screen: Color(0xFF8E99B3),
    doom: Color(0xFFFF5A6E),
    water: Color(0xFF55B6FF),
    steps: Color(0xFF4DD0C1),
    plant: Color(0xFF7ED36B),
    good: Color(0xFF4CD38A),
    bad: Color(0xFFFF6B6B),
    place: Color(0xFFC6D35C),
    photo: Color(0xFFFF72B2),
    journal: Color(0xFFC99A7B),
  );

  @override
  DataColors copyWith() => this;

  /// Data colours don't animate between themes: they switch.
  @override
  DataColors lerp(DataColors? other, double t) => t < 0.5 ? this : (other ?? this);
}

extension DataColorsOf on BuildContext {
  DataColors get dataColors => Theme.of(this).extension<DataColors>() ?? DataColors.light;
}
