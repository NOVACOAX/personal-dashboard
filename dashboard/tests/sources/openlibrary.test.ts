import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import { addFromOpenLibrary, fillFromOpenLibrary } from '../../server/books/openLibrary'
import { createPhysicalBook, getBook, upsertKavitaBook } from '../../server/books/store'
import { search, searchBook, workDescription } from '../../server/sources/openlibrary/client'

const searchBody = { docs: [{
  key: '/works/OL17930368W', title: 'Atomic Habits', author_name: ['James Clear'], first_publish_year: 2016,
  number_of_pages_median: 306, cover_i: 12539702, subject: ['Habit', 'Self-help', 'Behavior modification', 'Success', 'Psychology', 'Change'],
}] }

test('search asks Open Library with a plain user agent and maps the fields', async () => {
  const fetch = fakeFetch({ 'search.json': searchBody })
  const out = await search('atomic habits', fetch)
  expect(out).toEqual([{ key: '/works/OL17930368W', title: 'Atomic Habits', authors: ['James Clear'], year: 2016, pages: 306, coverId: 12539702, subjects: searchBody.docs[0]!.subject }])
  expect(fetch.calls[0]!.url).toBe('https://openlibrary.org/search.json?q=atomic+habits&limit=10&fields=key%2Ctitle%2Cauthor_name%2Cfirst_publish_year%2Cnumber_of_pages_median%2Ccover_i%2Csubject')
  expect((fetch.calls[0]!.init!.headers as Record<string, string>)['User-Agent']).toBe('PersonalDashboard/1.0')
})

test('work descriptions come as a string or as { value }', async () => {
  expect(await workDescription('/works/OL1W', fakeFetch({ '/works/OL1W.json': { description: 'Plain' } }))).toBe('Plain')
  expect(await workDescription('/works/OL2W', fakeFetch({ '/works/OL2W.json': { description: { type: '/type/text', value: 'Typed' } } }))).toBe('Typed')
  expect(await workDescription('/works/OL3W', fakeFetch({ '/works/OL3W.json': {} }))).toBeNull()
  // Only work keys are fetched: anything else could point the server at another Open Library path.
  const f = fakeFetch({})
  expect(await workDescription('/authors/OL1A', f)).toBeNull()
  expect(f.calls).toHaveLength(0)
})

test('adding from Open Library fills description and genres', async () => {
  const db = await createTestDb()
  const fetch = fakeFetch({ '/works/OL17930368W.json': { description: 'Tiny changes, remarkable results.', subjects: searchBody.docs[0]!.subject } })
  const b = await addFromOpenLibrary(db, { source: 'physical', title: 'Atomic Habits', authors: ['James Clear'], year: 2016, pages: 306, openLibraryKey: '/works/OL17930368W', coverId: 12539702, status: 'want' }, fetch)
  expect(b).toMatchObject({
    source: 'physical', title: 'Atomic Habits', status: 'want', description: 'Tiny changes, remarkable results.',
    genres: ['Habit', 'Self-help', 'Behavior modification', 'Success', 'Psychology'].slice(0, 5), coverRef: 'openlibrary:12539702',
  })
})

test('fill from Open Library only fills empty fields', async () => {
  const db = await createTestDb()
  const id = await upsertKavitaBook(db, { seriesId: 9, libraryId: 1, title: 'Atomic Habits', authors: ['James Clear'], year: null, pages: 320, genres: [], description: null, pagesRead: 0 })
  const fetch = fakeFetch({ 'search.json': searchBody, '/works/OL17930368W.json': { description: 'From Open Library' } })
  const r = (await fillFromOpenLibrary(db, id, fetch))!
  expect(r.book).toMatchObject({ pages: 320, year: 2016, description: 'From Open Library', genres: searchBody.docs[0]!.subject.slice(0, 5), openLibraryKey: '/works/OL17930368W', coverRef: 'kavita:9' })
  expect(fetch.calls[0]!.url).toContain('title=Atomic+Habits&author=James+Clear')
  // The filled fields are kept by the nightly Kavita sync, which has nothing for them.
  await upsertKavitaBook(db, { seriesId: 9, libraryId: 1, title: 'Atomic Habits', authors: ['James Clear'], year: null, pages: 320, genres: [], description: null, pagesRead: 0 })
  expect((await getBook(db, id))!.description).toBe('From Open Library')
  const manual = await createPhysicalBook(db, { title: 'Nothing found' })
  await expect(fillFromOpenLibrary(db, manual.id, fakeFetch({ 'search.json': { docs: [] } }))).resolves.toMatchObject({ matched: false, filled: [], book: { description: null } })
})

test('searchBook sends title and author, then title alone', async () => {
  const urls: string[] = []
  const f = (async (u: string) => {
    urls.push(String(u))
    return new Response(JSON.stringify({ docs: [] }), { status: 200 })
  }) as unknown as typeof fetch
  expect(await searchBook({ title: 'A Lie In Church', author: 'Juliet Ever' }, f)).toEqual([])
  expect(urls).toHaveLength(2)
  expect(urls[0]).toContain('title=A+Lie+In+Church&author=Juliet+Ever')
  expect(urls[1]).toContain('title=A+Lie+In+Church')
  expect(urls[1]).not.toContain('author=')
  expect(urls[0]).toContain('limit=10')
})

test('a dropped connection is retried, an HTTP error is not', async () => {
  let n = 0
  const flaky = (async () => {
    n++
    if (n < 3) throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })
    return new Response(JSON.stringify({ description: 'Third time' }), { status: 200 })
  }) as unknown as typeof fetch
  expect(await workDescription('/works/OL9W', flaky)).toBe('Third time')
  expect(n).toBe(3)
  let m = 0
  const notFound = (async () => { m++; return new Response('{}', { status: 404 }) }) as unknown as typeof fetch
  await expect(workDescription('/works/OL9W', notFound)).rejects.toThrow('HTTP 404')
  expect(m).toBe(1)
})
