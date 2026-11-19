import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { createTestDb } from '../helpers/db'
import { getIcon } from '../../server/images/icons'
import { ingestScreentime } from '../../server/sources/screentime/ingest'
import { getSetting, setSetting } from '../../server/settings/store'

const png = (px: number) => sharp({ create: { width: px, height: px, channels: 4, background: '#3366ff' } }).png().toBuffer()
const payload = (icons: Record<string, string>) => ({
  helperVersion: '1.0.0', sentAt: 1, names: {}, icons,
  devices: [{ id: 'M', name: 'Mac', platform: 'macos', source: 'k', sessions: [{ bundleId: 'com.apple.Safari', start: 1_000, end: 1_060 }] }],
})

test('icons over 200 KB or not PNG are dropped, the upload still succeeds', async () => {
  const db = await createTestDb()
  const dir = await mkdtemp(join(tmpdir(), 'pd-icons-'))
  const ok = (await png(128)).toString('base64')
  const big = Buffer.concat([await png(128), Buffer.alloc(210 * 1024)]).toString('base64')
  const jpeg = (await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } }).jpeg().toBuffer()).toString('base64')
  const res = await ingestScreentime(db, payload({ 'com.apple.Safari': ok, 'com.big.app': big, 'com.jpeg.app': jpeg, '../evil': ok }), { iconDir: dir })
  expect(res).toMatchObject({ ok: true, stored: 1, icons: 1 })
  expect(await readdir(dir)).toEqual(['app-com.apple.Safari.png'])
  const served = await getIcon(db, 'app-icon', 'com.apple.Safari', { dir })
  expect(served).toEqual({ file: join(dir, 'app-com.apple.Safari.png'), contentType: 'image/png' })
})

test('failed icons are remembered for a week', async () => {
  const db = await createTestDb()
  const dir = await mkdtemp(join(tmpdir(), 'pd-icons-'))
  const calls: string[] = []
  const failing = (async (u: string) => { calls.push(String(u)); return new Response('nope', { status: 404 }) }) as unknown as typeof fetch
  const at = (d: string) => () => new Date(d)
  expect(await getIcon(db, 'favicon', 'example.com', { dir, fetchFn: failing, now: at('2026-11-10T00:00:00Z') })).toBeNull()
  const tried = calls.length
  expect(tried).toBeGreaterThan(0)
  expect(await getSetting<Record<string, string>>(db, 'screentime.iconMisses')).toEqual({ 'favicon:example.com': '2026-11-10T00:00:00.000Z' })
  expect(await getIcon(db, 'favicon', 'example.com', { dir, fetchFn: failing, now: at('2026-11-16T00:00:00Z') })).toBeNull()
  expect(calls).toHaveLength(tried)
  // After a week it is asked for again, and a good icon is kept for next time.
  const good = (async () => new Response(await png(64), { status: 200, headers: { 'content-type': 'image/png' } })) as unknown as typeof fetch
  const got = await getIcon(db, 'favicon', 'example.com', { dir, fetchFn: good, now: at('2026-11-18T00:00:00Z') })
  expect(got).toEqual({ file: join(dir, 'favicon-example.com.webp'), contentType: 'image/webp' })
  expect((await sharp(await readFile(got!.file)).metadata()).width).toBeLessThanOrEqual(128)
  expect(await getSetting<Record<string, string>>(db, 'screentime.iconMisses')).toEqual({})
})

test('iPhone app icons come from the stored App Store artwork, Apple hosts only', async () => {
  const db = await createTestDb()
  const dir = await mkdtemp(join(tmpdir(), 'pd-icons-'))
  await setSetting(db, 'screentime.appArt', { 'com.burbn.instagram': 'https://is1-ssl.mzstatic.com/image/thumb/a/512x512bb.jpg', 'com.evil': 'https://evil.example/x.png' })
  const seen: string[] = []
  const fetchFn = (async (u: string) => { seen.push(String(u)); return new Response(await png(512), { status: 200 }) }) as unknown as typeof fetch
  expect(await getIcon(db, 'app-icon', 'com.burbn.instagram', { dir, fetchFn })).toEqual({ file: join(dir, 'app-com.burbn.instagram.webp'), contentType: 'image/webp' })
  expect(await getIcon(db, 'app-icon', 'com.evil', { dir, fetchFn })).toBeNull()
  expect(await getIcon(db, 'app-icon', 'com.unknown', { dir, fetchFn })).toBeNull()
  expect(seen).toEqual(['https://is1-ssl.mzstatic.com/image/thumb/a/512x512bb.jpg'])
})
