import { createTestDb } from '../../helpers/db'
import { fakeFetch } from '../../helpers/fetch'
import { runJob } from '../../../server/jobs/runner'
import { setSourceConfig } from '../../../server/lib/sourceConfig'
import { listBooks } from '../../../server/books/store'
import { kavitaLibrary } from '../../../server/sources/kavita/library'

test('library job syncs every series with its metadata', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'kavita', { baseUrl: 'http://kv', apiKey: 'KEY12345' })
  const fetch = fakeFetch({
    '/api/Plugin/authenticate': { token: 'jwt' },
    '/api/Library/libraries': [{ id: 1, name: 'Books', type: 2 }],
    '/api/Series/all-v2': [
      { id: 2, name: 'Dune', pages: 600, pagesRead: 150, libraryId: 1, format: 3 },
      { id: 3, name: 'Piranesi', pages: 250, pagesRead: 0, libraryId: 1, format: 3 },
    ],
    'seriesId=2': { summary: '<p>Spice</p>', genres: [{ title: 'Sci-Fi' }], writers: [{ name: 'Frank Herbert' }], releaseYear: 1965 },
    'seriesId=3': { summary: '', genres: [], writers: [{ name: 'Susanna Clarke' }], releaseYear: 0 },
  })
  const res = await runJob(db, kavitaLibrary, { fetch, now: () => new Date('2026-11-19T00:00:00Z') })
  expect(res.stats).toEqual({ books: 2, series: 2, splitSeries: 0 })
  const books = await listBooks(db, { sort: 'title' })
  expect(books.map(b => [b.title, b.authors, b.year, b.status, b.description, b.genres])).toEqual([
    ['Dune', ['Frank Herbert'], 1965, 'reading', 'Spice', ['Sci-Fi']],
    ['Piranesi', ['Susanna Clarke'], null, 'not-started', null, []],
  ])
  expect(books[0]!.coverRef).toBe('kavita:2')
})

test('library job skips when Kavita is not connected', async () => {
  const db = await createTestDb()
  const res = await runJob(db, kavitaLibrary, { fetch: fakeFetch({}), now: () => new Date() })
  expect(res.stats).toEqual({ skipped: 'not-configured' })
})

test('library job splits a Book-library series of several volumes into one book each', async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'kavita', { baseUrl: 'http://kv', apiKey: 'KEY12345' })
  const vols = (await import('../../fixtures/kavita/volumes-goosebumps.json')).default
  const fetch = fakeFetch({
    '/api/Plugin/authenticate': { token: 'jwt' },
    '/api/Library/libraries': [{ id: 1, name: 'Books', type: 2 }],
    '/api/Series/all-v2': [
      { id: 1, name: 'Goosebumps', pages: 74, pagesRead: 0, libraryId: 1, format: 3 },
      { id: 2, name: 'A Lie In Church', pages: 347, pagesRead: 0, libraryId: 1, format: 3 },
    ],
    'volumes?seriesId=1': vols,
    'volumes?seriesId=2': [{ id: 63, name: '100000', number: 100000, pages: 347, pagesRead: 0, seriesId: 2, chapters: [{ id: 63, titleName: 'A Lie In Church' }] }],
    'metadata?seriesId=1': { summary: '', genres: [], writers: [{ name: 'R. L. Stine' }], releaseYear: 0 },
    'metadata?seriesId=2': { summary: '', genres: [], writers: [{ name: 'Juliet Ever' }], releaseYear: 0 },
  })
  const res = await runJob(db, kavitaLibrary, { fetch, now: () => new Date('2026-11-21T00:00:00Z') })
  expect(res.stats).toEqual({ books: 4, series: 2, splitSeries: 1 })
  const books = await listBooks(db, { sort: 'title' })
  expect(books.map(b => [b.title, b.seriesIndex, b.seriesTitle ?? null])).toEqual([
    ['A Lie In Church', null, null],
    ['Monster Blood', 3, 'Goosebumps'],
    ['Stay Out of the Basement', 2, 'Goosebumps'],
    ['Welcome to Dead House', 1, 'Goosebumps'],
  ])
})

test("review: a failed libraries call doesn't make a second combined book of a split series", async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'kavita', { baseUrl: 'http://kv', apiKey: 'KEY12345' })
  const vols = (await import('../../fixtures/kavita/volumes-goosebumps.json')).default
  const routes = (libraries: unknown) => fakeFetch({
    '/api/Plugin/authenticate': { token: 'jwt' },
    '/api/Library/libraries': libraries,
    '/api/Series/all-v2': [{ id: 1, name: 'Goosebumps', pages: 74, pagesRead: 0, libraryId: 1, format: 3 }],
    'volumes?seriesId=1': vols,
    'metadata?seriesId=1': { summary: '', genres: [], writers: [{ name: 'R. L. Stine' }], releaseYear: 0 },
  })
  await runJob(db, kavitaLibrary, { fetch: routes([{ id: 1, name: 'Books', type: 2 }]), now: () => new Date('2026-11-21T00:00:00Z') })
  const again = await runJob(db, kavitaLibrary, { fetch: routes({ status: 500 }), now: () => new Date('2026-11-22T00:00:00Z') })
  expect(again.ok).toBe(false)
  const books = await listBooks(db, {})
  expect(books).toHaveLength(3)
  expect(books.filter(b => b.kavitaVolumeId === null)).toEqual([])
})
