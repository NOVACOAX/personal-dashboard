import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/reader/reader_settings.dart';

void main() {
  test('scrolling by default, Literata, sepia off', () async {
    final s = await ReaderSettings.load(MemoryKv());
    expect(s.mode, ReaderMode.scroll);
    expect(s.font, ReaderFont.literata);
    expect(s.theme, ReaderTheme.light);
    expect(s.matchSystem, isFalse);
  });

  test('settings are kept on this device', () async {
    final kv = MemoryKv();
    await (await ReaderSettings.load(kv)).copyWith(mode: ReaderMode.paged, size: 21, theme: ReaderTheme.sepia, font: ReaderFont.atkinson).save(kv);
    final s = await ReaderSettings.load(kv);
    expect([s.mode, s.size, s.theme, s.font], [ReaderMode.paged, 21, ReaderTheme.sepia, ReaderFont.atkinson]);
  });

  test('matching the system gives the dark page at night', () async {
    final s = (await ReaderSettings.load(MemoryKv())).copyWith(matchSystem: true, theme: ReaderTheme.sepia);
    expect(s.pageTheme(Brightness.dark), ReaderTheme.dark);
    expect(s.pageTheme(Brightness.light), ReaderTheme.sepia);
  });

  test('what reader.js gets: a wide window caps the column and pages go two by two', () {
    const s = ReaderSettings();
    final phone = s.toJs(Brightness.light, width: 412);
    expect(phone, containsPair('mode', 'scroll'));
    expect(phone['font'], contains('Literata'));
    expect(phone['columns'], 1);
    final mac = s.copyWith(mode: ReaderMode.paged).toJs(Brightness.light, width: 1100);
    expect(mac['maxWidth'], 70);
    expect(mac['columns'], 2);
  });
}
