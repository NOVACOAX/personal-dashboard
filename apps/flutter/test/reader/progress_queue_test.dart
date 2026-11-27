import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/db.dart';
import 'package:personal_dashboard/habits/habits_repo.dart';
import 'package:personal_dashboard/reader/kavita_api.dart';
import 'package:personal_dashboard/reader/models.dart';
import 'package:personal_dashboard/reader/progress_queue.dart';

import 'fake_kavita.dart';

const config = Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'install-1');

void main() {
  late FakeKavitaDashboard k;
  late ProgressQueue q;
  late KavitaApi kavita;
  late AppDb db;
  late Api api;

  ReaderPosition at(int page, {int chapter = 20, bool back = false, int minute = 0}) => ReaderPosition(
      seriesId: 1, volumeId: 20, chapterId: chapter, libraryId: 1, page: page, bookScrollId: '//body/div[1]/p[1]', at: DateTime.utc(2026, 11, 26, 17, minute), deliberateBack: back);

  setUp(() {
    k = FakeKavitaDashboard();
    db = AppDb(NativeDatabase.memory());
    q = ProgressQueue(db);
    final client = MockClient(k.handle);
    api = Api(config.withUrls([Uri.parse('https://a.ts.net:10000')]), client: client);
    kavita = KavitaApi(() async => api);
  });

  test('two queued places for a chapter keep the newer one', () async {
    await q.add(at(12, minute: 1));
    await q.add(at(9, minute: 0)); // older, arrived late
    await q.add(at(3, chapter: 18, minute: 2));
    expect((await q.pending()).map((p) => (p.chapterId, p.page)), unorderedEquals([(20, 12), (18, 3)]));
  });

  test('Kavita further on (page 40) drops a queued page 30', () async {
    k.progress[20] = {'volumeId': 20, 'chapterId': 20, 'pageNum': 40, 'seriesId': 1, 'libraryId': 1, 'bookScrollId': null, 'lastModifiedUtc': '2026-11-26T18:00:00'};
    await q.add(at(30));
    expect(await q.flush(kavita), (sent: 0, dropped: 1));
    expect(k.saved, isEmpty);
    expect(await q.pending(), isEmpty);
    expect(k.progress[20]!['pageNum'], 40);
  });

  test('going back on purpose (after Kavita last moved) is sent', () async {
    k.progress[20] = {'volumeId': 20, 'chapterId': 20, 'pageNum': 40, 'seriesId': 1, 'libraryId': 1, 'bookScrollId': null, 'lastModifiedUtc': '2026-11-26T16:00:00'};
    await q.add(at(30, back: true));
    expect(await q.flush(kavita), (sent: 1, dropped: 0));
    expect(k.saved.single['pageNum'], 30);
  });

  test('a further place is sent; Kavita with no progress takes it', () async {
    await q.add(at(7));
    expect(await q.flush(kavita), (sent: 1, dropped: 0));
    expect(k.saved.single, containsPair('bookScrollId', '//body/div[1]/p[1]'));
    expect(await q.pending(), isEmpty);
  });

  test('a failed flush keeps it', () async {
    await q.add(at(7));
    k.online = false;
    expect(await q.flush(kavita), (sent: 0, dropped: 0));
    expect(await q.pending(), hasLength(1));
    k.online = true;
    k.failProgress = 503;
    expect(await q.flush(kavita), (sent: 0, dropped: 0));
    expect(await q.pending(), hasLength(1));
  });

  test('every outbox drain (the hourly sync, a reconnect) sends what waited', () async {
    await q.add(at(9));
    final habits = HabitsRepo(db: db, kv: DbKv(db), api: () async => api, now: () => DateTime.utc(2026, 11, 26, 18));
    await habits.drainWith(api);
    expect(k.saved.single['pageNum'], 9);
    expect(await q.pending(), isEmpty);
  });

  test('a place Kavita refuses is dropped and the rest still go', () async {
    await q.add(at(7, chapter: 18, minute: 0));
    await q.add(at(9, minute: 1));
    k.failProgress = 400;
    await q.flush(kavita);
    k.failProgress = null;
    expect(await q.pending(), isEmpty);
  });

  test('a place made before Kavita last moved is dropped, even one gone back to on purpose', () async {
    // Kavita moved at 18:00 (on the Mac); the queued place is from 17:00.
    k.progress[20] = {'volumeId': 20, 'chapterId': 20, 'pageNum': 40, 'seriesId': 1, 'libraryId': 1, 'bookScrollId': null, 'lastModifiedUtc': '2026-11-26T18:00:00'};
    await q.add(at(30, back: true));
    expect(await q.flush(kavita), (sent: 0, dropped: 1));
    expect(k.progress[20]!['pageNum'], 40);
  });

  test('Kavita\'s time is UTC', () async {
    k.progress[20] = {'volumeId': 20, 'chapterId': 20, 'pageNum': 4, 'seriesId': 1, 'libraryId': 1, 'bookScrollId': null, 'lastModifiedUtc': '2026-11-26T18:00:00.123'};
    expect((await kavita.getProgress(20))!.at, DateTime.utc(2026, 11, 26, 18, 0, 0, 123));
  });
}
