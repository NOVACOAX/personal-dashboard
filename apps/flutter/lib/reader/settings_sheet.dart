import 'package:flutter/material.dart';

import 'reader_settings.dart';

/// Aa: how the book looks (mockup (c)). Every change shows behind the sheet at once ([onChanged]).
Future<void> showReaderSettings(BuildContext context, {required ReaderSettings settings, required ValueChanged<ReaderSettings> onChanged}) {
  var s = settings;
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    barrierColor: Colors.black26,
    builder: (context) => StatefulBuilder(builder: (context, setState) {
      void set(ReaderSettings n) {
        setState(() => s = n);
        onChanged(n);
      }

      final t = Theme.of(context);
      Widget row(String label, Widget child) => Padding(
            padding: const EdgeInsets.only(bottom: 14),
            child: Row(children: [SizedBox(width: 104, child: Text(label, style: t.textTheme.bodyMedium?.copyWith(color: t.colorScheme.onSurfaceVariant))), Expanded(child: child)]),
          );
      return SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            SegmentedButton<ReaderMode>(
              segments: const [
                ButtonSegment(value: ReaderMode.scroll, icon: Icon(Icons.swap_vert), label: Text('Scroll')),
                ButtonSegment(value: ReaderMode.paged, icon: Icon(Icons.auto_stories_outlined), label: Text('Pages')),
              ],
              selected: {s.mode},
              onSelectionChanged: (v) => set(s.copyWith(mode: v.first)),
            ),
            const SizedBox(height: 14),
            Row(children: [
              for (final f in ReaderFont.values)
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 10),
                        side: BorderSide(color: f == s.font ? t.colorScheme.primary : t.colorScheme.outlineVariant, width: f == s.font ? 2 : 1),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      onPressed: () => set(s.copyWith(font: f)),
                      child: Column(children: [
                        Text('Aa', style: TextStyle(fontSize: 22, fontFamily: f == ReaderFont.system ? null : f.css.split(',').first.replaceAll("'", ''))),
                        Text(f.label, style: t.textTheme.labelSmall),
                      ]),
                    ),
                  ),
                ),
            ]),
            const SizedBox(height: 14),
            row('Size', Row(children: [
              IconButton.filledTonal(tooltip: 'Smaller', onPressed: () => set(s.copyWith(size: s.size - 1)), icon: const Icon(Icons.text_decrease)),
              Expanded(child: Slider(value: s.size, min: ReaderSettings.sizes.min, max: ReaderSettings.sizes.max, divisions: 14, onChanged: (v) => set(s.copyWith(size: v)))),
              IconButton.filledTonal(tooltip: 'Larger', onPressed: () => set(s.copyWith(size: s.size + 1)), icon: const Icon(Icons.text_increase)),
            ])),
            row('Line spacing', SegmentedButton<double>(
              segments: const [
                ButtonSegment(value: 1.4, icon: Icon(Icons.density_small)),
                ButtonSegment(value: 1.6, icon: Icon(Icons.density_medium)),
                ButtonSegment(value: 1.8, icon: Icon(Icons.density_large)),
              ],
              selected: {s.lineHeight},
              onSelectionChanged: (v) => set(s.copyWith(lineHeight: v.first)),
            )),
            row('Margins', SegmentedButton<int>(
              segments: const [ButtonSegment(value: 0, label: Text('Narrow')), ButtonSegment(value: 1, label: Text('Medium')), ButtonSegment(value: 2, label: Text('Wide'))],
              selected: {s.margin},
              onSelectionChanged: (v) => set(s.copyWith(margin: v.first)),
            )),
            Row(children: [
              for (final th in ReaderTheme.values)
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(12),
                      onTap: () => set(s.copyWith(theme: th)),
                      child: Container(
                        height: 48,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: themeColors(th).bg,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: th == s.theme ? t.colorScheme.primary : t.colorScheme.outlineVariant, width: th == s.theme ? 2 : 1),
                        ),
                        child: Text(switch (th) { ReaderTheme.light => 'Light', ReaderTheme.sepia => 'Sepia', ReaderTheme.dark => 'Dark' }, style: TextStyle(color: themeColors(th).fg, fontWeight: FontWeight.w500)),
                      ),
                    ),
                  ),
                ),
            ]),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Match system (dark at night)'),
              value: s.matchSystem,
              onChanged: (v) => set(s.copyWith(matchSystem: v)),
            ),
          ]),
        ),
      );
    }),
  );
}
