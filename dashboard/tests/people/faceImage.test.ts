import sharp from 'sharp'
import { ImageFetchError } from '../../server/images/cache'
import { imageFetcher } from '../../server/images/sources'
import { cropFace, faceKey } from '../../server/people/faceImage'
import { facePath } from '../../server/people/profile'
import { getPerson, insertPerson } from '../../server/people/store'
import { createTestDb } from '../helpers/db'

/** 400×200: the left half red, the right half blue. */
async function halves(): Promise<Buffer> {
  const w = 400, h = 200
  const raw = Buffer.alloc(w * h * 3)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(x < w / 2 ? [255, 0, 0] : [0, 0, 255], (y * w + x) * 3)
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer()
}
async function pixel(buf: Buffer, x: number, y: number) {
  const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true })
  const i = (y * info.width + x) * info.channels
  return { r: data[i], b: data[i + 2], width: info.width, height: info.height }
}

test('a crop cuts the square it names, at the size asked', async () => {
  const out = await cropFace(await halves(), { x: 0.5, y: 0, w: 0.5 }, 512)
  const px = await pixel(out, 256, 256)
  expect(px).toMatchObject({ width: 512, height: 512 })
  expect(px.b).toBeGreaterThan(200)
  expect(px.r).toBeLessThan(50)
})

test('no crop gives a centred square', async () => {
  const px = await pixel(await cropFace(await halves(), undefined, 512), 10, 256)
  expect(px).toMatchObject({ width: 512, height: 512 })
  expect(px.r).toBeGreaterThan(200)
})

test('a crop running past the bottom is moved back inside', async () => {
  const px = await pixel(await cropFace(await halves(), { x: 0, y: 0.9, w: 0.5 }, 64), 32, 32)
  expect(px).toMatchObject({ width: 64, height: 64 })
})

test('the key changes with the crop and is a safe image id', () => {
  const a = { kind: 'immich-asset' as const, id: 'a-1', crop: { x: 0.1, y: 0.2, w: 0.5 } }
  expect(faceKey(7, a)).toBe(faceKey(7, { ...a, crop: { ...a.crop } }))
  expect(faceKey(7, a)).not.toBe(faceKey(7, { ...a, crop: { ...a.crop, x: 0.2 } }))
  // The image cache's keys take letters, digits and dashes only.
  expect(faceKey(7, a)).toMatch(/^7-[0-9a-f]{10}$/)
})

test('the face path follows the pick', async () => {
  const db = await createTestDb()
  const crop = await insertPerson(db, { name: 'Amani Test', immichPersonId: 'i1', photo: { kind: 'immich-asset', id: 'a-1', crop: { x: 0, y: 0, w: 0.5 } } })
  const contactPhoto = await insertPerson(db, { name: 'Baraka Sample', photo: { kind: 'google-contact', id: 'c1' } })
  expect(await facePath(db, crop)).toBe(`/api/images/person-face/${faceKey(crop.id, crop.photo!)}`)
  expect(await facePath(db, contactPhoto)).toBe('/api/images/google-contact/c1')
})

test('a face key that no longer matches the pick is not found', async () => {
  const db = await createTestDb()
  const p = await insertPerson(db, { name: 'Amani Test', photo: { kind: 'immich-asset', id: 'a-1', crop: { x: 0, y: 0, w: 0.5 } } })
  const stale = faceKey(p.id, { kind: 'immich-asset', id: 'a-1', crop: { x: 0.1, y: 0, w: 0.5 } })
  await expect(imageFetcher(db, 'person-face', stale)).rejects.toBeInstanceOf(ImageFetchError)
  await expect(imageFetcher(db, 'person-face', `${p.id + 1}-0000000000`)).rejects.toMatchObject({ status: 404 })
  expect((await getPerson(db, p.id))!.photo).toBeTruthy()
})
