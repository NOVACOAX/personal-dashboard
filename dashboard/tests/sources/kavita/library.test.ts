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
    '/api/Series/all-v2': [
      { id: 2, name: 'Dune', pages: 600, pagesRead: 150, libraryId: 1, format: 3 },
      { id: 3, name: 'Piranesi', pages: 250, pagesRead: 0, libraryId: 1, format: 3 },
    ],
    'seriesId=2': { summary: '<p>Spice</p>', genres: [{ title: 'Sci-Fi' }], writers: [{ name: 'Frank Herbert' }], releaseYear: 1965 },
    'seriesId=3': { summary: '', genres: [], writers: [{ name: 'Susanna Clarke' }], releaseYear: 0 },
  })
  const res = await runJob(db, kavitaLibrary, { fetch, now: () => new Date('2026-11-19T00:00:00Z') })
  expect(res.stats).toEqual({ books: 2 })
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
