import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from 'node:crypto'

// Chirp Journal's end-to-end encryption, ported from the app's
// lib/services/sync/journal_crypto.dart and checked against vectors that code made
// (tests/scripts/chirp_vectors.dart). Change nothing here without regenerating them.

/** RFC 5869's "no salt" (HashLen zero bytes), as the app passes it. */
const NO_SALT = Buffer.alloc(32)

function hkdf(key: Buffer, info: string): Buffer {
  return Buffer.from(hkdfSync('sha256', key, NO_SALT, `chirp-journal/${info}`, 32))
}

/** base64(nonce(12) ‖ ciphertext ‖ tag(16)), like the app's `_seal`. */
function seal(key: Buffer, plain: Buffer, aad: Buffer): string {
  const nonce = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, nonce)
  c.setAAD(aad)
  return Buffer.concat([nonce, c.update(plain), c.final(), c.getAuthTag()]).toString('base64')
}

function open(key: Buffer, sealed: string, aad: Buffer): Buffer {
  const bytes = Buffer.from(sealed, 'base64')
  if (bytes.length < 28) throw new Error('sealed data is too short')
  const d = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
  d.setAAD(aad)
  d.setAuthTag(bytes.subarray(bytes.length - 16))
  return Buffer.concat([d.update(bytes.subarray(12, bytes.length - 16)), d.final()])
}

/** `cjk_<id>.<auth secret>.<unlock secret>` → the bearer token (no unlock part) and the unlock part. */
export function parseApiKey(key: string): { bearer: string; unlock: string } {
  const m = /^(cjk_[^.\s]+\.[^.\s]+)\.([^.\s]+)$/.exec(key.trim())
  if (!m) throw new Error('not a Chirp API key')
  return { bearer: m[1]!, unlock: m[2]! }
}

/** The journal key from `GET /v1/keys/self`'s `wrappedKey`, opened with the key's unlock part (server README, "API keys"). */
export function unwrapKeyJournalKey(unlock: string, wrapped: string): Buffer {
  const wrapKey = Buffer.from(hkdfSync('sha256', Buffer.from(unlock, 'base64url'), NO_SALT, 'chirp-journal/api-key', 32))
  return open(wrapKey, wrapped, Buffer.from('api-key'))
}

export function md5Hex(b: Buffer): string {
  return createHash('md5').update(b).digest('hex')
}

const CHUNK = 1 << 20
const MAGIC = Buffer.from('CJM1', 'latin1')

/** Encrypts and decrypts one journal's data with its journal key. */
export class JournalCipher {
  private constructor(
    private readonly recordKey: Buffer,
    private readonly mediaKey: Buffer,
    private readonly idKey: Buffer,
  ) {}

  static from(journalKey: Buffer): JournalCipher {
    return new JournalCipher(hkdf(journalKey, 'records'), hkdf(journalKey, 'media'), hkdf(journalKey, 'media-id'))
  }

  /** The server's id for entry [entryId]: an HMAC, so the server never learns when it was written. */
  recordId(entryId: string): string {
    return createHmac('sha256', this.idKey).update(`record:${entryId}`).digest('hex')
  }

  /** The server's id for media whose content hash (md5, lowercase hex) is [md5]. */
  mediaId(md5: string): string {
    return createHmac('sha256', this.idKey).update(md5).digest('hex')
  }

  sealRecord(serverId: string, plain: Buffer): string {
    return seal(this.recordKey, plain, Buffer.from(`record:${serverId}`))
  }

  /** Throws when [sealed] was altered or belongs to another record. */
  openRecord(serverId: string, sealed: string): Buffer {
    return open(this.recordKey, sealed, Buffer.from(`record:${serverId}`))
  }

  /** Short encrypted text, such as a media file's hash (`x-chirp-meta`). */
  sealText(text: string): string {
    return seal(this.recordKey, Buffer.from(text, 'utf8'), Buffer.from('text'))
  }

  openText(sealed: string): string {
    return open(this.recordKey, sealed, Buffer.from('text')).toString('utf8')
  }

  /**
   * A media file as the app's `encryptFile` writes it: `CJM1`, the chunk size (uint32), an 8-byte random
   * prefix, then each 1 MiB chunk sealed with nonce prefix ‖ uint32 index and AAD [1] on the last chunk, [0]
   * before it. The last chunk is the one nothing follows (a file of exactly 1 MiB is one chunk, marked last;
   * an empty file is one empty chunk), as the app's loop decides it.
   */
  encryptMedia(plain: Buffer): Buffer {
    const header = Buffer.alloc(16)
    MAGIC.copy(header)
    header.writeUInt32BE(CHUNK, 4)
    const prefix = randomBytes(8)
    prefix.copy(header, 8)
    const parts: Buffer[] = [header]
    let at = 0
    for (let index = 0; ; index++) {
      const current = plain.subarray(at, at + CHUNK)
      at += current.length
      const last = at >= plain.length
      const nonce = Buffer.alloc(12)
      prefix.copy(nonce)
      nonce.writeUInt32BE(index, 8)
      const c = createCipheriv('aes-256-gcm', this.mediaKey, nonce)
      c.setAAD(Buffer.from([last ? 1 : 0]))
      parts.push(c.update(current), c.final(), c.getAuthTag())
      if (last) break
    }
    return Buffer.concat(parts)
  }
}
