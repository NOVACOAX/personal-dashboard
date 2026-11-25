import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:personal_dashboard/app/platform.dart';
import 'package:personal_dashboard/app/services.dart';
import 'package:personal_dashboard/core/db.dart';

void main() {
  test('the Mac has no Dart collectors: its screen time comes from the helper', () async {
    final db = AppDb(NativeDatabase.memory());
    expect(await platformCollectors(db, background: false, platform: AppPlatform.macos), isEmpty);
    await db.close();
  });
}
