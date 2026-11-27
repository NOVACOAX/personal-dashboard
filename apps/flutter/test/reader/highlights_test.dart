import 'package:drift/native.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/db.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/core/outbox.dart';
import 'package:personal_dashboard/reader/highlights.dart';
import 'package:personal_dashboard/reader/highlights_sheet.dart';
import 'package:personal_dashboard/reader/kavita_api.dart';
import 'package:personal_dashboard/reader/models.dart';

import 'fake_kavita.dart';

const config = Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'install-1');
const where = (chapterId: 20, volumeId: 20, seriesId: 1, libraryId: 1);

void main() {
  late FakeKavitaDashboard k;
  late HighlightsRepo repo;
  late Outbox outbox;
  late Api api;

  setUp(() {
    k = FakeKavitaDashboard();
    final db = AppDb(NativeDatabase.memory());
    outbox = Outbox(db);
    api = Api(config.withUrls([Uri.parse('https://a.ts.net:10000')]), client: MockClient(k.handle));
    repo = HighlightsRepo(kavita: KavitaApi(() async => api), kv: MemoryKv(), outbox: outbox);
  });

  Future<Annotation> add({String color = 'green', String? note, int page = 2, String text = 'two words'}) =>
      repo.add(where: where, page: page, xPath: '//body/div[1]/p[$page]', endingXPath: '//body/div[1]/p[${page + 1}]', text: text, color: color, note: note);

  test('the colours map to Kavita slots by the nearest colour, both ways', () {
    expect({for (final c in ['amber', 'green', 'pink', 'blue']) c: HighlightsRepo.colorSlot(c)}, {'amber': 2, 'green': 1, 'pink': 4, 'blue': 0});
    expect([0, 1, 2, 3, 4].map(HighlightsRepo.slotColor), ['blue', 'green', 'amber', 'amber', 'pink']);
  });

  test('a green highlight is created in Kavita with the green slot and shows at once', () async {
    final a = await add();
    expect(k.annotations.values.single, containsPair('selectedSlotIndex', 1));
    expect(k.annotations.values.single, containsPair('xPath', '//body/div[1]/p[2]'));
    expect(a.id, k.annotations.keys.single);
    expect((await repo.forChapter(20)).single.selectedText, 'two words');
  });

  test('offline it shows at once, waits, and goes when Kavita can be reached', () async {
    k.online = false;
    final a = await add(note: 'Mine');
    expect(a.id, isNull);
    expect((await repo.forChapter(20)).single.note, 'Mine');
    k.online = true;
    await repo.flush();
    expect(k.annotations.values.single, containsPair('commentHtml', '<p>Mine</p>'));
    expect((await repo.forChapter(20)).single.id, isNotNull);
  });

  test('a create whose answer was lost after Kavita made it is not made twice', () async {
    k.loseNextCreate = true;
    await add();
    expect(k.annotations, hasLength(1));
    await repo.flush();
    expect(k.annotations, hasLength(1));
    expect((await repo.forChapter(20)).single.id, k.annotations.keys.single);
  });

  test('editing and deleting are sent to Kavita, offline too', () async {
    final a = await add();
    k.online = false;
    final edited = await repo.edit(a, color: 'pink', note: 'Changed');
    expect(edited.selectedSlotIndex, 4);
    expect((await repo.forChapter(20)).single.note, 'Changed');
    k.online = true;
    await repo.flush();
    expect(k.annotations[a.id]!['selectedSlotIndex'], 4);
    expect(k.annotations[a.id]!['commentHtml'], '<p>Changed</p>');
    expect(k.annotations[a.id]!['comment'], '{"ops":[{"insert":"Changed\\n"}]}');
    k.online = false;
    await repo.remove(edited);
    expect(await repo.forChapter(20), isEmpty);
    k.online = true;
    await repo.flush();
    expect(k.annotations, isEmpty);
  });

  test('one made and deleted offline never reaches Kavita', () async {
    k.online = false;
    final a = await add();
    await repo.remove(a);
    k.online = true;
    await repo.flush();
    expect(k.annotations, isEmpty);
    expect(k.requests.where((r) => r.contains('Annotation/create')), isEmpty);
  });

  test('a note on the whole book goes to the dashboard\'s book notes through the outbox', () async {
    await repo.bookNote(102, 'A thought about the whole book');
    await outbox.drain(api);
    expect(k.notes.single, containsPair('bookId', 102));
    expect(k.notes.single, containsPair('text', 'A thought about the whole book'));
    expect(k.notes.single['clientId'], isNotNull);
  });

  test('two highlights made at once, while a drain runs too, each reach Kavita exactly once', () async {
    final other = HighlightsRepo(kavita: KavitaApi(() async => api), kv: repo.kv, outbox: Outbox(outbox.db));
    await Future.wait([add(page: 2, text: 'first'), add(page: 4, text: 'second'), other.flush(), repo.flush()]);
    await repo.flush();
    expect(k.annotations.values.map((a) => a['selectedText']).toList()..sort(), ['first', 'second']);
    expect((await repo.forChapter(20)).map((a) => a.id), everyElement(isNotNull));
  });

  testWidgets('the highlights sheet lists them in page order; tapping one gives it back', (t) async {
    final list = [
      const Annotation(id: 2, chapterId: 20, volumeId: 20, seriesId: 1, libraryId: 1, pageNumber: 9, xPath: 'b', endingXPath: 'b', selectedText: 'Later on', selectedSlotIndex: 2),
      const Annotation(id: 1, chapterId: 20, volumeId: 20, seriesId: 1, libraryId: 1, pageNumber: 3, xPath: 'a', endingXPath: 'a', selectedText: 'Early on', selectedSlotIndex: 1, comment: 'A note'),
      const Annotation(localId: 'x', chapterId: 20, volumeId: 20, seriesId: 1, libraryId: 1, pageNumber: 5, xPath: 'c', endingXPath: 'c', selectedText: 'Not sent', selectedSlotIndex: 0),
    ];
    Annotation? picked;
    await t.pumpWidget(MaterialApp(home: Builder(builder: (context) => TextButton(
      onPressed: () async => picked = (await showHighlightsSheet(context, highlights: list, onBookNote: (_) async {}))?.annotation,
      child: const Text('open'),
    ))));
    await t.tap(find.text('open'));
    await t.pumpAndSettle();
    final ys = [for (final s in ['Early on', 'Not sent', 'Later on']) t.getTopLeft(find.text(s)).dy];
    expect(ys, orderedEquals([...ys]..sort()));
    expect(find.text('A note'), findsOneWidget);
    expect(find.text('Waiting to send'), findsOneWidget);
    await t.tap(find.text('Later on'));
    await t.pumpAndSettle();
    expect(picked!.id, 2);
  });
}
