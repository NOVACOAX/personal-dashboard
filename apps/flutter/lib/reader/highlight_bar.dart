import 'package:flutter/material.dart';

import 'highlights_sheet.dart';

/// The bar over a selection or a highlight (mockup (e)): the four colours, then Note and Copy (a selection) or
/// Note and Delete (a highlight, its colour ticked).
class HighlightBar extends StatelessWidget {
  const HighlightBar({super.key, required this.onColor, required this.onNote, this.current, this.onCopy, this.onDelete});
  final ValueChanged<String> onColor;
  final VoidCallback onNote;
  final String? current;
  final VoidCallback? onCopy, onDelete;

  static const colors = ['amber', 'green', 'pink', 'blue'];

  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return Material(
      elevation: 6,
      color: s.surfaceContainerHighest,
      borderRadius: BorderRadius.circular(28),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          for (final c in colors)
            Tooltip(
              message: '${c[0].toUpperCase()}${c.substring(1)}',
              child: InkResponse(
                onTap: () => onColor(c),
                radius: 20,
                child: Container(
                  width: 30, height: 30, margin: const EdgeInsets.symmetric(horizontal: 3),
                  decoration: BoxDecoration(
                    color: highlightColor(context, c), shape: BoxShape.circle,
                    border: c == current ? Border.all(color: s.onSurface, width: 2.5) : null,
                  ),
                  child: c == current ? const Icon(Icons.check, size: 16, color: Colors.white) : null,
                ),
              ),
            ),
          Container(width: 1, height: 24, margin: const EdgeInsets.symmetric(horizontal: 6), color: s.outlineVariant),
          TextButton.icon(onPressed: onNote, icon: const Icon(Icons.edit_note, size: 18), label: const Text('Note')),
          if (onCopy != null) TextButton.icon(onPressed: onCopy, icon: const Icon(Icons.content_copy, size: 18), label: const Text('Copy')),
          if (onDelete != null) IconButton(tooltip: 'Delete', onPressed: onDelete, icon: const Icon(Icons.delete_outline)),
        ]),
      ),
    );
  }
}
