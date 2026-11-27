import 'package:flutter/material.dart';

import '../app/data_colors.dart';
import 'highlights.dart';
import 'models.dart';

/// The colour a highlight is drawn in, from the dashboard's data colours.
Color highlightColor(BuildContext context, String color) {
  final c = context.dataColors;
  return switch (color) { 'green' => c.music, 'pink' => c.photo, 'blue' => c.water, _ => c.read };
}

/// A highlight picked in the sheet: jump to it ([hold] false) or change it ([hold] true).
typedef PickedHighlight = ({Annotation annotation, bool hold});

/// The book's highlights in page order, with their notes (mockup (f)); "Note on this book" writes one for the
/// dashboard's book page.
Future<PickedHighlight?> showHighlightsSheet(BuildContext context, {required List<Annotation> highlights, required Future<void> Function(String) onBookNote}) {
  final list = [...highlights]..sort((a, b) => a.pageNumber.compareTo(b.pageNumber));
  return showModalBottomSheet<PickedHighlight>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (context) {
      final t = Theme.of(context);
      return DraggableScrollableSheet(
        expand: false,
        initialChildSize: .75,
        maxChildSize: .92,
        builder: (context, scroll) => ListView(controller: scroll, padding: const EdgeInsets.fromLTRB(20, 0, 20, 24), children: [
          Row(children: [
            Text('Highlights · ${list.length}', style: t.textTheme.titleMedium),
            const Spacer(),
            FilledButton.tonalIcon(
              icon: const Icon(Icons.add),
              label: const Text('Note on this book'),
              onPressed: () async {
                final text = await showNoteEditor(context, title: 'Note on this book');
                if (text != null && text.trim().isNotEmpty) await onBookNote(text);
              },
            ),
          ]),
          if (list.isEmpty) const Padding(padding: EdgeInsets.only(top: 24), child: Text('No highlights yet. Select some text to make one.')),
          for (final a in list)
            InkWell(
              onTap: () => Navigator.of(context).pop((annotation: a, hold: false)),
              onLongPress: () => Navigator.of(context).pop((annotation: a, hold: true)),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: IntrinsicHeight(
                  child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                    Container(width: 4, decoration: BoxDecoration(color: highlightColor(context, HighlightsRepo.slotColor(a.selectedSlotIndex)), borderRadius: BorderRadius.circular(2))),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(a.selectedText.replaceAll(RegExp(r'\s+'), ' ').trim(), style: t.textTheme.bodyLarge?.copyWith(fontFamily: 'Georgia')),
                        if (a.note != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 4),
                            child: Row(children: [Icon(Icons.sticky_note_2_outlined, size: 16, color: t.colorScheme.onSurfaceVariant), const SizedBox(width: 6), Expanded(child: Text(a.note!))]),
                          ),
                        const SizedBox(height: 4),
                        Row(children: [
                          Text('Page ${a.pageNumber + 1}', style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                          if (a.id == null) ...[
                            const SizedBox(width: 8),
                            Icon(Icons.schedule, size: 14, color: t.colorScheme.onSurfaceVariant),
                            const SizedBox(width: 2),
                            Text('Waiting to send', style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                          ],
                        ]),
                      ]),
                    ),
                  ]),
                ),
              ),
            ),
        ]),
      );
    },
  );
}

/// The note editor (mockup (e)); null when cancelled.
Future<String?> showNoteEditor(BuildContext context, {required String title, String? initial, String? quote, Color? quoteColor}) {
  final c = TextEditingController(text: initial);
  return showModalBottomSheet<String>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (context) => Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, MediaQuery.viewInsetsOf(context).bottom + 20),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(title, style: Theme.of(context).textTheme.titleMedium),
        if (quote != null) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
            decoration: BoxDecoration(border: Border(left: BorderSide(color: quoteColor ?? Colors.amber, width: 4)), color: (quoteColor ?? Colors.amber).withValues(alpha: .1)),
            child: Text(quote, maxLines: 4, overflow: TextOverflow.ellipsis, style: const TextStyle(fontFamily: 'Georgia')),
          ),
        ],
        const SizedBox(height: 12),
        TextField(controller: c, autofocus: true, minLines: 3, maxLines: 8, decoration: const InputDecoration(labelText: 'Your note', border: OutlineInputBorder())),
        const SizedBox(height: 12),
        Row(mainAxisAlignment: MainAxisAlignment.end, children: [
          TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancel')),
          const SizedBox(width: 8),
          FilledButton(onPressed: () => Navigator.of(context).pop(c.text), child: const Text('Save')),
        ]),
      ]),
    ),
  );
}
