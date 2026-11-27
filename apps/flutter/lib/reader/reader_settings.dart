import 'dart:convert';

import 'package:flutter/material.dart';

import '../core/kv.dart';

enum ReaderMode { scroll, paged }

enum ReaderTheme { light, sepia, dark }

/// The four fonts the user approved (build 5 mockups): Literata, Source Serif, Atkinson Hyperlegible and the system's.
/// The first three are bundled with reader.css (assets/reader/fonts); the fallbacks after them are only a safety net.
enum ReaderFont {
  literata('Literata', "'Literata', 'Iowan Old Style', Georgia, serif"),
  sourceSerif('Source Serif', "'Source Serif 4', 'Source Serif Pro', 'Iowan Old Style', Georgia, serif"),
  atkinson('Atkinson', "'Atkinson Hyperlegible', 'Avenir Next', Verdana, sans-serif"),
  system('System', "system-ui, -apple-system, Roboto, 'Segoe UI', sans-serif");

  const ReaderFont(this.label, this.css);
  final String label;
  final String css;
}

/// A theme's page and text colours (the mockups' light, sepia and dark).
({Color bg, Color fg, Color fg2, Color bar, Color line}) themeColors(ReaderTheme t) => switch (t) {
      ReaderTheme.light => (bg: const Color(0xfffbfaf6), fg: const Color(0xff1f1d1a), fg2: const Color(0xff6b6660), bar: const Color(0xfff2efe8), line: const Color(0xffe2ddd2)),
      ReaderTheme.sepia => (bg: const Color(0xfff4ecd8), fg: const Color(0xff3b2f1e), fg2: const Color(0xff7a6a50), bar: const Color(0xffebe1c7), line: const Color(0xffdccfae)),
      ReaderTheme.dark => (bg: const Color(0xff141414), fg: const Color(0xffd9d4cc), fg2: const Color(0xff8f8a82), bar: const Color(0xff1f1f1f), line: const Color(0xff2e2e2e)),
    };

/// How the book looks, kept per device (`reader.settings` in kv). Scrolling is the default (the user).
@immutable
class ReaderSettings {
  const ReaderSettings({
    this.mode = ReaderMode.scroll, this.font = ReaderFont.literata, this.size = 18, this.lineHeight = 1.6, this.margin = 1,
    this.theme = ReaderTheme.light, this.matchSystem = false,
  });
  final ReaderMode mode;
  final ReaderFont font;

  /// Text size in CSS pixels (14–28).
  final double size;

  /// 1.4, 1.6 or 1.8.
  final double lineHeight;

  /// 0 narrow, 1 medium, 2 wide.
  final int margin;
  final ReaderTheme theme;

  /// Light page by day, dark at night, with the system.
  final bool matchSystem;

  static const key = 'reader.settings';
  static const sizes = (min: 14.0, max: 28.0);
  static const lineHeights = [1.4, 1.6, 1.8];
  static const margins = [12, 24, 40];

  ReaderTheme pageTheme(Brightness system) => matchSystem ? (system == Brightness.dark ? ReaderTheme.dark : (theme == ReaderTheme.dark ? ReaderTheme.light : theme)) : theme;

  /// What reader.js gets. A wide window (the Mac) caps the column at about 70 characters, and paged mode shows two
  /// pages side by side.
  Map<String, Object> toJs(Brightness system, {required double width}) {
    final wide = width >= 700;
    return {
      'mode': mode.name,
      'theme': pageTheme(system).name,
      'font': font.css,
      'size': size,
      'lineHeight': lineHeight,
      'margin': margins[margin.clamp(0, 2)],
      'maxWidth': wide ? 70 : 0,
      'columns': wide && mode == ReaderMode.paged ? 2 : 1,
    };
  }

  ReaderSettings copyWith({ReaderMode? mode, ReaderFont? font, double? size, double? lineHeight, int? margin, ReaderTheme? theme, bool? matchSystem}) => ReaderSettings(
        mode: mode ?? this.mode, font: font ?? this.font, size: (size ?? this.size).clamp(sizes.min, sizes.max).toDouble(), lineHeight: lineHeight ?? this.lineHeight,
        margin: margin ?? this.margin, theme: theme ?? this.theme, matchSystem: matchSystem ?? this.matchSystem,
      );

  static Future<ReaderSettings> load(KeyValueStore kv) async {
    final raw = await kv.get(key);
    if (raw == null) return const ReaderSettings();
    try {
      final j = jsonDecode(raw) as Map<String, dynamic>;
      T pick<T extends Enum>(List<T> values, Object? name, T fallback) => values.where((v) => v.name == name).firstOrNull ?? fallback;
      return ReaderSettings(
        mode: pick(ReaderMode.values, j['mode'], ReaderMode.scroll), font: pick(ReaderFont.values, j['font'], ReaderFont.literata),
        size: (j['size'] as num?)?.toDouble() ?? 18, lineHeight: (j['lineHeight'] as num?)?.toDouble() ?? 1.6, margin: (j['margin'] as num?)?.toInt() ?? 1,
        theme: pick(ReaderTheme.values, j['theme'], ReaderTheme.light), matchSystem: j['matchSystem'] == true,
      );
    } on Object {
      return const ReaderSettings();
    }
  }

  Future<void> save(KeyValueStore kv) => kv.set(key, jsonEncode({
        'mode': mode.name, 'font': font.name, 'size': size, 'lineHeight': lineHeight, 'margin': margin, 'theme': theme.name, 'matchSystem': matchSystem,
      }));
}
