import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/reader/kavita_api.dart';
import 'package:personal_dashboard/reader/library_repo.dart';

import 'fake_kavita.dart';

const config = Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'install-1');

void main() {
  late FakeKavitaDashboard d;
  late LibraryRepo repo;
  late MemoryKv kv;

  setUp(() {
    d = FakeKavitaDashboard();
    kv = MemoryKv();
    final client = MockClient(d.handle);
    Future<Api?> api() async => Api(config.withUrls([Uri.parse('https://a.ts.net:10000')]), client: client);
    repo = LibraryRepo(api: api, kavita: KavitaApi(api), kv: kv);
  });

  test('Kavita books get their chapters, format and progress from Kavita; paper books stay as they are', () async {
    final books = await repo.books().last;
    final dead = books.firstWhere((b) => b.title == 'Welcome to Dead House');
    expect([dead.chapterIds, dead.format, dead.kavitaSeriesId, dead.kavitaVolumeId, dead.libraryId, dead.pages, dead.progressPage], [[20], 'epub', 1, 20, 1, 20, 6]);
    final church = books.firstWhere((b) => b.title == 'A Lie in Church');
    expect([church.chapterIds, church.format, church.pages], [[64], 'pdf', 347]);
    final saga = books.firstWhere((b) => b.title == 'Saga, Vol. 1');
    expect(saga.format, 'other');
    expect(saga.readable, isFalse);
    expect(books.firstWhere((b) => b.title == 'The Overstory').isPaper, isTrue);
    // One volumes call per series, not per book.
    expect(d.requests.where((r) => r.contains('Series/volumes')).length, 3);
  });

  test('offline, the library is the cached one', () async {
    await repo.books().last;
    d.online = false;
    final again = await repo.books().toList();
    expect(again, hasLength(1));
    expect(again.single.map((b) => b.title), containsAll(['Welcome to Dead House', 'A Lie in Church', 'The Overstory']));
  });

  test('the first answer is the cache, then the fresh one', () async {
    await kv.set(LibraryRepo.cacheKey, jsonEncode([]));
    final answers = await repo.books().toList();
    expect(answers.first, isEmpty);
    expect(answers.last, isNotEmpty);
  });

  test('continue reading is the book opened last in Hearth, else the newest Kavita book being read', () async {
    final books = await repo.books().last;
    expect((await repo.continueReading(books))!.title, 'Stay Out of the Basement');
    await repo.opened(books.firstWhere((b) => b.title == 'A Lie in Church'));
    expect((await repo.continueReading(books))!.title, 'A Lie in Church');
  });

  test('minutes left come from Kavita\'s reading-time estimate and the pages left', () async {
    final books = await repo.books().last;
    final dead = books.firstWhere((b) => b.title == 'Welcome to Dead House');
    // 0.93 h for 20 pages, 6 read → 14 pages × 2.8 min.
    expect(dead.minutesLeft, 39);
  });

  test('a missing fixture would fail loudly', () {
    expect(File('test/fixtures/kavita/volumes-goosebumps.json').existsSync(), isTrue);
  });
}
