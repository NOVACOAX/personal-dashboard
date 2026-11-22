import { createTestDb } from '../helpers/db'
import { fakeFetch } from '../helpers/fetch'
import { runJob } from '../../server/jobs/runner'
import { setSourceConfig } from '../../server/lib/sourceConfig'
import { getSetting } from '../../server/settings/store'
import { jellyfinLibraries } from '../../server/sources/jellyfin/jobs'
import { excludedItemIds } from '../../server/sources/jellyfin/excluded'

test("the libraries job stores the Trailers library's item ids", async () => {
  const db = await createTestDb()
  await setSourceConfig(db, 'jellyfin', { baseUrl: 'http://jf', apiKey: 'KEY', userId: 'u1' })
  const fetch = fakeFetch({
    '/Library/VirtualFolders': [
      { Name: 'Shows', ItemId: 'a1', CollectionType: 'tvshows' },
      { Name: 'Movies', ItemId: 'b2', CollectionType: 'movies' },
      { Name: 'Trailers', ItemId: 'T-3', CollectionType: 'movies' },
    ],
    'ParentId=T-3': { Items: [{ Id: 'X-1' }, { Id: 'x2' }, { Id: 'x3' }], TotalRecordCount: 3 },
  })
  const res = await runJob(db, jellyfinLibraries, { fetch, now: () => new Date('2026-11-21T04:20:00Z') })
  expect(res.stats).toEqual({ libraries: ['Trailers'], ids: 3 })
  const s = await getSetting<{ libraries: string[]; ids: string[]; at: string }>(db, 'jellyfin.excludedItemIds')
  expect(s).toEqual({ libraries: ['Trailers'], ids: ['x1', 'x2', 'x3'], at: '2026-11-21T04:20:00.000Z' })
  expect(fetch.calls.some(c => c.url.includes('ParentId=T-3') && c.url.includes('Recursive=true'))).toBe(true)
  expect(await excludedItemIds(db)).toEqual(new Set(['x1', 'x2', 'x3']))
})
