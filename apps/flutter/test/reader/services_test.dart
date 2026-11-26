import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';
import 'package:personal_dashboard/core/api.dart';
import 'package:personal_dashboard/core/config.dart';
import 'package:personal_dashboard/core/db.dart';
import 'package:personal_dashboard/core/kv.dart';
import 'package:personal_dashboard/habits/covers.dart';
import 'package:personal_dashboard/reader/models.dart';
import 'package:personal_dashboard/reader/services.dart';

import 'fake_kavita.dart';

const config = Config(urls: [], token: 'pd_x', deviceName: 'android', installId: 'install-1');

void main() {
  test('a reader left open while the user read further elsewhere doesn\'t send Kavita back; it moves to Kavita\'s place', () async {
    final k = FakeKavitaDashboard();
    var now = DateTime.utc(2026, 11, 26, 17, 0);
    final api = Api(config.withUrls([Uri.parse('https://a.ts.net:10000')]), client: MockClient(k.handle));
    final r = ReaderServices(api: () async => api, kv: MemoryKv(), db: AppDb(NativeDatabase.memory()), now: () => now, covers: Covers(api: () async => api));
    final behind = <ReaderPosition>[];
    r.onBehind = behind.add;
    ReaderPosition at(int page) => ReaderPosition(seriesId: 1, volumeId: 20, chapterId: 20, libraryId: 1, page: page, bookScrollId: '//body/div[1]/p[1]', at: now);

    r.opened(20);
    await r.sendProgress(at(5));
    expect(k.saved.single['pageNum'], 5);
    // On the Mac, 5 minutes later, the user reads on to page 20.
    k.progress[20] = {'volumeId': 20, 'chapterId': 20, 'pageNum': 20, 'seriesId': 1, 'libraryId': 1, 'bookScrollId': '//body/div[1]/p[9]', 'lastModifiedUtc': '2026-11-26T17:05:00'};
    // The phone is picked up again 15 minutes later: its first scroll is still on page 5.
    now = now.add(const Duration(minutes: 15));
    await r.sendProgress(at(5));
    expect(k.saved, hasLength(1));
    expect(k.progress[20]!['pageNum'], 20);
    expect(behind.single.page, 20);
    // From Kavita's place on, it sends as usual.
    await r.sendProgress(at(21));
    expect(k.saved.last['pageNum'], 21);
  });
}
