import 'package:flutter/material.dart';

import 'models.dart';

/// The book's contents from Kavita, the current entry marked (mockup (d)). When Kavita has one entry or none (most of
/// The user's EPUBs), the pages are listed under it, by their first words when Hearth has the page. Returns the page.
Future<int?> showTocSheet(BuildContext context, {required List<TocItem> toc, required int pages, required int current, Map<int, String> firstWords = const {}}) {
  return showModalBottomSheet<int>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (context) {
      final t = Theme.of(context);
      final flat = <(TocItem, int)>[];
      void walk(List<TocItem> items, int depth) {
        for (final i in items) {
          flat.add((i, depth));
          walk(i.children, depth + 1);
        }
      }

      walk(toc, 0);
      final here = flat.lastWhere((e) => e.$1.page <= current, orElse: () => flat.isEmpty ? (const TocItem(title: '', page: 0), 0) : flat.first).$1;
      final listPages = flat.length <= 1;
      return DraggableScrollableSheet(
        expand: false,
        initialChildSize: .75,
        maxChildSize: .92,
        builder: (context, scroll) => ListView(controller: scroll, padding: const EdgeInsets.fromLTRB(8, 0, 8, 24), children: [
          Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 8), child: Text('Contents', style: t.textTheme.titleMedium)),
          for (final (item, depth) in flat)
            ListTile(
              contentPadding: EdgeInsets.only(left: 16 + depth * 20.0, right: 16),
              leading: identical(item, here) ? Icon(Icons.bookmark, color: t.colorScheme.primary) : null,
              title: Text(item.title, style: identical(item, here) ? TextStyle(color: t.colorScheme.primary, fontWeight: FontWeight.w500) : null),
              trailing: Text('${item.page + 1}'),
              onTap: () => Navigator.of(context).pop(item.page),
            ),
          if (listPages)
            for (var p = 0; p < pages; p++)
              ListTile(
                contentPadding: const EdgeInsets.only(left: 36, right: 16),
                title: Text(firstWords[p] != null ? '“${firstWords[p]}…”' : 'Page ${p + 1}', maxLines: 1, overflow: TextOverflow.ellipsis,
                    style: p == current ? TextStyle(color: t.colorScheme.primary, fontWeight: FontWeight.w500) : null),
                trailing: Text('${p + 1}'),
                onTap: () => Navigator.of(context).pop(p),
              ),
        ]),
      );
    },
  );
}
