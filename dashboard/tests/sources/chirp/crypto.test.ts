import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { JournalCipher, md5Hex, parseApiKey, unwrapKeyJournalKey } from '../../../server/sources/chirp/crypto'
import vectors from '../../fixtures/chirp/vectors.json'

// Vectors from the Chirp app's own code: tests/scripts/chirp_vectors.dart (how to rerun it is at its top).
const fixtures = fileURLToPath(new URL('../../fixtures/chirp/', import.meta.url))
const journalKey = Buffer.from(vectors.journalKey, 'base64')
const cipher = JournalCipher.from(journalKey)

/** The same bytes chirp_vectors.dart makes: three chunks, the last one short. */
function mediaPlain(): Buffer {
  const out = Buffer.alloc(vectors.mediaLength)
  let x = 12345
  for (let i = 0; i < out.length; i++) {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff
    out[i] = (x >> 16) & 0xff
  }
  return out
}

/** Reads a CJM1 file (the reverse of encryptMedia), as the app's decryptFile does. */
function decryptMedia(key: Buffer, file: Buffer): Buffer {
  if (file.subarray(0, 4).toString('latin1') !== 'CJM1') throw new Error('not CJM1')
  const size = file.readUInt32BE(4)
  const prefix = file.subarray(8, 16)
  const parts: Buffer[] = []
  let at = 16
  for (let index = 0; ; index++) {
    const take = Math.min(size + 16, file.length - at)
    const last = at + take >= file.length
    const chunk = file.subarray(at, at + take)
    const nonce = Buffer.alloc(12)
    prefix.copy(nonce)
    nonce.writeUInt32BE(index, 8)
    const d = createDecipheriv('aes-256-gcm', key, nonce)
    d.setAAD(Buffer.from([last ? 1 : 0]))
    d.setAuthTag(chunk.subarray(chunk.length - 16))
    parts.push(d.update(chunk.subarray(0, chunk.length - 16)), d.final())
    at += take
    if (last) break
  }
  return Buffer.concat(parts)
}

const mediaKey = () => Buffer.from(hkdfSync('sha256', journalKey, Buffer.alloc(32), 'chirp-journal/media', 32))

/** Wraps a journal key for an API key the way Chirp's web page does (web/app.js). */
function wrapForApiKey(unlock: string, key: Buffer): string {
  const wrap = Buffer.from(hkdfSync('sha256', Buffer.from(unlock, 'base64url'), Buffer.alloc(32), 'chirp-journal/api-key', 32))
  const nonce = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', wrap, nonce)
  c.setAAD(Buffer.from('api-key'))
  return Buffer.concat([nonce, c.update(key), c.final(), c.getAuthTag()]).toString('base64')
}

describe('Chirp crypto against the app', () => {
  it('derives the same record id', () => {
    expect(cipher.recordId(vectors.entryId)).toBe(vectors.recordId)
  })

  it('opens a record the app sealed', () => {
    expect(cipher.openRecord(vectors.recordId, vectors.sealedRecord).toString('base64')).toBe(vectors.payload)
  })

  it('opens text the app sealed', () => {
    expect(cipher.openText(vectors.sealedText)).toBe(vectors.text)
  })

  it('derives the same media id', () => {
    expect(cipher.mediaId(vectors.md5)).toBe(vectors.mediaId)
  })

  it('reads a media file the app encrypted', () => {
    const file = readFileSync(`${fixtures}media.cjm`)
    expect(decryptMedia(mediaKey(), file).equals(mediaPlain())).toBe(true)
  })

  it('unwraps the API key copy of the journal key', () => {
    expect(unwrapKeyJournalKey(vectors.unlockSecret, vectors.wrappedKey).equals(journalKey)).toBe(true)
  })

  it('splits an API key, keeping the unlock part out of the bearer', () => {
    expect(parseApiKey('cjk_a.b.c')).toEqual({ bearer: 'cjk_a.b', unlock: 'c' })
    expect(() => parseApiKey('cjk_a.b')).toThrow('not a Chirp API key')
    expect(() => parseApiKey('nope')).toThrow('not a Chirp API key')
  })

  it('refuses a tampered record, or one under another id', () => {
    const bytes = Buffer.from(vectors.sealedRecord, 'base64')
    bytes[20] ^= 1
    expect(() => cipher.openRecord(vectors.recordId, bytes.toString('base64'))).toThrow()
    expect(() => cipher.openRecord('other', vectors.sealedRecord)).toThrow()
  })

  it('round-trips its own records, text and media', () => {
    const plain = Buffer.from('{"format":2}')
    expect(cipher.openRecord('abc', cipher.sealRecord('abc', plain)).equals(plain)).toBe(true)
    expect(cipher.openText(cipher.sealText('hello'))).toBe('hello')
    for (const length of [0, 5, 1 << 20, (1 << 20) + 1]) {
      const data = randomBytes(length)
      expect(decryptMedia(mediaKey(), cipher.encryptMedia(data)).equals(data)).toBe(true)
    }
  })

  it('hashes md5 as lowercase hex', () => {
    expect(md5Hex(Buffer.alloc(0))).toBe('d41d8cd98f00b204e9800998ecf8427e')
    expect(md5Hex(Buffer.from('x'))).toBe(createHash('md5').update('x').digest('hex'))
  })

  // Writes what this port sealed, for `chirp_vectors.dart open` to check with the app's code.
  it.runIf(process.env.CHIRP_WRITE_TS === '1')('writes from-ts.json for the app to open', () => {
    const plain = Buffer.from(vectors.payload, 'base64')
    writeFileSync(`${fixtures}from-ts.cjm`, cipher.encryptMedia(mediaPlain()))
    writeFileSync(`${fixtures}from-ts.json`, JSON.stringify({
      record: { id: vectors.recordId, sealed: cipher.sealRecord(vectors.recordId, plain), plain: vectors.payload },
      text: { sealed: cipher.sealText('dashboard text'), plain: 'dashboard text' },
      media: { file: 'from-ts.cjm' },
      wrappedKey: wrapForApiKey(vectors.unlockSecret, journalKey),
    }))
  })
})
