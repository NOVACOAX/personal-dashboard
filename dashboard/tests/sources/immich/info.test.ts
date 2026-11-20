import { photoInfoFrom } from '../../../server/sources/immich/info'

// What Immich's GET /api/assets/:id answers (the parts the viewer reads).
const detail = (over: Record<string, unknown> = {}, exif: Record<string, unknown> | null = {}) => ({
  id: 'a1', type: 'IMAGE', originalFileName: 'IMG_0001.HEIC',
  fileCreatedAt: '2026-11-17T07:30:00.000Z', localDateTime: '2026-11-17T10:30:00.000Z',
  duration: null, isFavorite: false,
  exifInfo: exif === null ? null : {
    make: 'Apple', model: 'iPhone 15', lensModel: 'iPhone 15 back dual wide camera 6.86mm f/1.6',
    fNumber: 1.8, exposureTime: '1/120', iso: 100, focalLength: 26,
    exifImageWidth: 4032, exifImageHeight: 3024, fileSizeInByte: 2_345_678,
    city: 'Nairobi', state: 'Nairobi County', country: 'Kenya',
    ...exif,
  },
  people: [{ id: 'p1', name: 'Alex' }, { id: 'p2', name: '' }],
  ...over,
})

test('a photo with full EXIF', () => {
  expect(photoInfoFrom(detail() as never)).toEqual({
    id: 'a1', isVideo: false, takenAt: '2026-11-17T07:30:00.000Z', fileName: 'IMG_0001.HEIC',
    width: 4032, height: 3024, sizeBytes: 2_345_678,
    place: 'Nairobi, Kenya', camera: 'Apple iPhone 15', lens: 'iPhone 15 back dual wide camera 6.86mm f/1.6',
    exposure: 'f/1.8 · 1/120 s · ISO 100 · 26 mm',
    people: [{ id: 'p1', name: 'Alex' }], durationSec: null,
  })
})

test('the make is not repeated when the model starts with it', () => {
  expect(photoInfoFrom(detail({}, { make: 'samsung', model: 'Samsung SM-S918B' }) as never).camera).toBe('Samsung SM-S918B')
  expect(photoInfoFrom(detail({}, { make: null, model: 'Pixel 8' }) as never).camera).toBe('Pixel 8')
  expect(photoInfoFrom(detail({}, { make: 'SONY', model: null }) as never).camera).toBe('SONY')
})

test('exposure time: seconds as a number become a fraction; a second or more stays seconds', () => {
  expect(photoInfoFrom(detail({}, { exposureTime: 0.008333 }) as never).exposure).toBe('f/1.8 · 1/120 s · ISO 100 · 26 mm')
  expect(photoInfoFrom(detail({}, { exposureTime: '0.008333' }) as never).exposure).toBe('f/1.8 · 1/120 s · ISO 100 · 26 mm')
  expect(photoInfoFrom(detail({}, { exposureTime: 2 }) as never).exposure).toBe('f/1.8 · 2 s · ISO 100 · 26 mm')
  expect(photoInfoFrom(detail({}, { exposureTime: '2.5' }) as never).exposure).toBe('f/1.8 · 2.5 s · ISO 100 · 26 mm')
})

test('exposure keeps only the parts it has', () => {
  expect(photoInfoFrom(detail({}, { fNumber: null, iso: null }) as never).exposure).toBe('1/120 s · 26 mm')
  expect(photoInfoFrom(detail({}, { fNumber: null, exposureTime: null, iso: null, focalLength: null }) as never).exposure).toBeNull()
  expect(photoInfoFrom(detail({}, { focalLength: 6.86 }) as never).exposure).toBe('f/1.8 · 1/120 s · ISO 100 · 6.9 mm')
})

test('place: city and country; the state only when there is no city', () => {
  expect(photoInfoFrom(detail({}, { city: null }) as never).place).toBe('Nairobi County, Kenya')
  expect(photoInfoFrom(detail({}, { city: null, state: null }) as never).place).toBe('Kenya')
  expect(photoInfoFrom(detail({}, { city: null, state: null, country: null }) as never).place).toBeNull()
})

test('no EXIF at all: nulls, never throws', () => {
  const info = photoInfoFrom(detail({ people: undefined, originalFileName: undefined }, null) as never)
  expect(info).toMatchObject({ width: null, height: null, sizeBytes: null, place: null, camera: null, lens: null, exposure: null, people: [], fileName: '' })
})

test('size falls back to the asset’s own width and height', () => {
  expect(photoInfoFrom(detail({ width: 1920, height: 1080 }, { exifImageWidth: null, exifImageHeight: null }) as never)).toMatchObject({ width: 1920, height: 1080 })
})

test('a video knows its length (Immich 3.1 sends milliseconds; older sent H:MM:SS.ffffff)', () => {
  expect(photoInfoFrom(detail({ type: 'VIDEO', duration: 42_000 }) as never)).toMatchObject({ isVideo: true, durationSec: 42 })
  expect(photoInfoFrom(detail({ type: 'VIDEO', duration: '0:01:05.500000' }) as never).durationSec).toBe(65.5)
})
