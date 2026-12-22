// Test vectors for the dashboard's port of Chirp Journal's encryption
// (dashboard/server/sources/chirp/crypto.ts), made by the Chirp app's own
// code, so the port is checked against the app and not only against itself.
//
// Run from the Chirp app checkout (it only reads that code, never edits it):
//
//   cd ~/Developer/magpie_journal
//   ~/develop/flutter/bin/dart run \
//     --packages=.dart_tool/package_config.json \
//     <repo>/dashboard/tests/scripts/chirp_vectors.dart \
//     gen <repo>/dashboard/tests/fixtures/chirp
//
// writes vectors.json and media.cjm there. The other direction, opening what
// the TypeScript port sealed (tests/fixtures/chirp/from-ts.json, written by
// `CHIRP_WRITE_TS=1 pnpm vitest run tests/sources/chirp/crypto.test.ts`):
//
//   ... chirp_vectors.dart open <repo>/dashboard/tests/fixtures/chirp/from-ts.json
//
// prints `ok` or fails. Every key and secret here is made up.

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:chirp_journal/services/sync/journal_crypto.dart';
import 'package:cryptography/cryptography.dart';

final journalKey = List<int>.generate(32, (i) => i);
final unlockSecret = List<int>.generate(32, (i) => 100 + i);
const entryId = '1734870000000000';
const md5 = 'd41d8cd98f00b204e9800998ecf8427e';
const text = 'd41d8cd98f00b204e9800998ecf8427e';

/// Three chunks, the last one short.
const mediaLength = 2 * JournalCipher.chunkSize + 4096;

/// The same bytes the TypeScript test makes: a small LCG.
Uint8List mediaPlain() {
  final out = Uint8List(mediaLength);
  var x = 12345;
  for (var i = 0; i < mediaLength; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out[i] = (x >> 16) & 0xff;
  }
  return out;
}

/// A record the way `SyncRecord.toJson` writes one (built by hand: the
/// model imports Flutter, which `dart run` can't load).
Map<String, Object?> payload() => {
  'format': 2,
  'entry': {
    'id': entryId,
    'json': jsonEncode([
      {'insert': 'Dinner with Ama\nIt rained all evening.\n'},
    ]),
    'images': ['MA_IMG-1734870000000001.jpg'],
    'videos': <String>[],
    'audio': <String>[],
    'labels': ['dinner'],
    'latitude': null,
    'longitude': null,
    'address': null,
    'timestamp': '2024-12-22T15:20:00.000',
    'favorite': false,
    'updatedAt': '2024-12-22T15:25:00.000',
    'deletedAt': null,
    'mood': 4,
    'pinned': false,
    'backgroundId': null,
    'promptId': null,
    'privacyLevel': 0,
    'feelings': ['calm'],
    'kind': null,
    'people': <String>[],
    'sealed': null,
    'updateDays': <int>[],
  },
  'media': {'MA_IMG-1734870000000001.jpg': md5},
};

String b64url(List<int> bytes) =>
    base64Url.encode(bytes).replaceAll(RegExp(r'=+$'), '');

/// What the server's web page does when it makes an API key (web/app.js):
/// HKDF-SHA256(unlock secret, info `chirp-journal/api-key`, no salt), then
/// AES-256-GCM with AAD `api-key`, sealed as nonce ‖ ciphertext ‖ MAC.
Future<String> wrapForApiKey(List<int> journalKey) async {
  final wrapKey = await Hkdf(hmac: Hmac.sha256(), outputLength: 32).deriveKey(
    secretKey: SecretKey(unlockSecret),
    info: utf8.encode('chirp-journal/api-key'),
    nonce: List<int>.filled(32, 0),
  );
  final gcm = AesGcm.with256bits();
  final box = await gcm.encrypt(
    journalKey,
    secretKey: wrapKey,
    nonce: gcm.newNonce(),
    aad: utf8.encode('api-key'),
  );
  return base64.encode(box.concatenation());
}

Future<void> gen(String outDir) async {
  final cipher = await JournalCipher.fromJournalKey(journalKey);
  final recordId = cipher.recordId(entryId);
  final plain = utf8.encode(jsonEncode(payload()));

  final source = File('${Directory.systemTemp.path}/chirp_vectors_plain');
  await source.writeAsBytes(mediaPlain());
  await cipher.encryptFile(source, File('$outDir/media.cjm'));
  await source.delete();

  final vectors = {
    'note': 'Made by tests/scripts/chirp_vectors.dart from the Chirp app. '
        'Every key here is made up.',
    'journalKey': base64.encode(journalKey),
    'unlockSecret': b64url(unlockSecret),
    'wrappedKey': await wrapForApiKey(journalKey),
    'entryId': entryId,
    'recordId': recordId,
    'payload': base64.encode(plain),
    'sealedRecord': await cipher.sealRecord(recordId, plain),
    'text': text,
    'sealedText': await cipher.sealText(text),
    'md5': md5,
    'mediaId': cipher.mediaId(md5),
    'mediaLength': mediaLength,
  };
  await File('$outDir/vectors.json').writeAsString(
    '${const JsonEncoder.withIndent('  ').convert(vectors)}\n',
  );
  stdout.writeln('wrote $outDir/vectors.json and media.cjm');
}

Future<void> open(String path) async {
  final cipher = await JournalCipher.fromJournalKey(journalKey);
  final input = jsonDecode(await File(path).readAsString()) as Map;

  void check(bool ok, String what) {
    if (!ok) {
      stderr.writeln('mismatch: $what');
      exit(1);
    }
  }

  final record = input['record'] as Map;
  final opened = await cipher.openRecord(
    record['id'] as String,
    record['sealed'] as String,
  );
  check(base64.encode(opened) == record['plain'], 'record');

  final sealedText = input['text'] as Map;
  check(
    await cipher.openText(sealedText['sealed'] as String) ==
        sealedText['plain'],
    'text',
  );

  final media = File(
    '${File(path).parent.path}/${(input['media'] as Map)['file']}',
  );
  final target = File('${Directory.systemTemp.path}/chirp_vectors_open');
  await cipher.decryptFile(media, target);
  final got = await target.readAsBytes();
  await target.delete();
  final want = mediaPlain();
  check(got.length == want.length, 'media length');
  for (var i = 0; i < want.length; i++) {
    if (got[i] != want[i]) check(false, 'media byte $i');
  }

  // The wrapped key the TypeScript test wrapped opens like the web page's.
  final wrapKey = await Hkdf(hmac: Hmac.sha256(), outputLength: 32).deriveKey(
    secretKey: SecretKey(unlockSecret),
    info: utf8.encode('chirp-journal/api-key'),
    nonce: List<int>.filled(32, 0),
  );
  final gcm = AesGcm.with256bits();
  final unwrapped = await gcm.decrypt(
    SecretBox.fromConcatenation(
      base64.decode(input['wrappedKey'] as String),
      nonceLength: 12,
      macLength: 16,
    ),
    secretKey: wrapKey,
    aad: utf8.encode('api-key'),
  );
  check(base64.encode(unwrapped) == base64.encode(journalKey), 'wrapped key');

  stdout.writeln('ok');
}

Future<void> main(List<String> args) async {
  if (args.length == 2 && args[0] == 'gen') return gen(args[1]);
  if (args.length == 2 && args[0] == 'open') return open(args[1]);
  stderr.writeln('usage: chirp_vectors.dart gen <dir> | open <from-ts.json>');
  exit(64);
}
