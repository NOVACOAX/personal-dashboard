import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/reader/epub/reader_bridge.dart';

void main() {
  test('every message reader.js sends is understood', () {
    ReaderMessage? m(Map<String, dynamic> j) => ReaderMessage.parse(jsonEncode(j));
    expect(m({'type': 'ready'}), isA<ReadyMessage>());
    final p = m({'type': 'position', 'page': 3, 'xpath': '//body/div[1]/p[2]', 'progress': .4}) as PositionMessage;
    expect([p.page, p.xpath, p.progress], [3, '//body/div[1]/p[2]', .4]);
    expect(m({'type': 'activity'}), isA<ActivityMessage>());
    final s = m({'type': 'selection', 'page': 2, 'xPath': '//body/div[1]/p[1]', 'endingXPath': '//body/div[1]/p[2]', 'text': 'two words', 'rect': {'x': 10, 'y': 200, 'w': 120, 'h': 40}}) as SelectionMessage;
    expect([s.page, s.xPath, s.endingXPath, s.text, s.rect.top], [2, '//body/div[1]/p[1]', '//body/div[1]/p[2]', 'two words', 200.0]);
    expect(m({'type': 'selection', 'clear': true}), isA<SelectionClearedMessage>());
    expect((m({'type': 'tapHighlight', 'id': '41'}) as TapHighlightMessage).id, '41');
    final e = m({'type': 'edge', 'dir': 'next', 'page': 4}) as EdgeMessage;
    expect([e.next, e.page], [true, 4]);
    expect((m({'type': 'edge', 'dir': 'prev', 'page': 4}) as EdgeMessage).next, isFalse);
    expect(m({'type': 'tap', 'zone': 'middle'}), isA<TapMessage>());
    final l = m({'type': 'link', 'page': 7, 'part': 'ch2'}) as LinkMessage;
    expect([l.page, l.part], [7, 'ch2']);
    expect(ReaderMessage.parse('not json'), isNull);
    expect(m({'type': 'something new'}), isNull);
  });

  test('commands are calls of Hearth.* with JSON arguments', () async {
    final sent = <String>[];
    final b = ReaderBridge((js) async => sent.add(js));
    await b.open([(page: 2, html: '<div>"x"</div>')], {'mode': 'scroll'}, page: 2, xpath: '//body/div[1]');
    await b.append(3, '<p>y</p>');
    await b.scrollToXPath(2, '//body/div[1]/p[4]');
    await b.colors({'41': 'amber'});
    expect(sent[0], 'Hearth.open([{"page":2,"html":"<div>\\"x\\"</div>"}],{"mode":"scroll"},{"page":2,"xpath":"//body/div[1]"})');
    expect(sent[1], 'Hearth.append(3,"<p>y</p>")');
    expect(sent[2], 'Hearth.scrollToXPath(2,"//body/div[1]/p[4]")');
    expect(sent[3], 'Hearth.colors({"41":"amber"})');
  });
}
