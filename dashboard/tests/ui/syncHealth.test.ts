import { sourceSyncNote, syncHealth, pageSyncNotes } from '../../app/utils/syncHealth'

const NOW = Date.parse('2026-11-18T12:00:00Z')
const ok = (minsAgo: number) => ({ lastRun: { ok: true, finishedAt: new Date(NOW - minsAgo * 60_000).toISOString() } })
const failed = { lastRun: { ok: false, finishedAt: new Date(NOW - 60_000).toISOString() } }
const running = { lastRun: { ok: null, finishedAt: null } }
const never = { lastRun: null }

describe('syncHealth', () => {
  test('dates "all synced" by the job that synced longest ago, not the newest', () => {
    expect(syncHealth([ok(1), ok(3 * 24 * 60)], NOW)).toEqual({ warn: false, text: 'All sources synced 3 days ago' })
    expect(syncHealth([ok(4), ok(1)], NOW).text).toBe('All sources synced 4 min ago')
    expect(syncHealth([ok(0)], NOW).text).toBe('All sources synced just now')
  })
  test('a job that never ran is not described as synced', () => {
    expect(syncHealth([ok(2), never], NOW)).toEqual({ warn: false, text: '1 source not synced yet' })
    expect(syncHealth([never, never], NOW).text).toBe('Waiting for the first sync')
  })
  test('a running job is not failing and not yet synced', () => {
    expect(syncHealth([ok(2), running], NOW)).toEqual({ warn: false, text: 'Syncing 1 source…' })
  })
  test('failing jobs win and warn', () => {
    expect(syncHealth([ok(2), failed, running, never], NOW)).toEqual({ warn: true, text: '1 source failing' })
    expect(syncHealth([failed, failed], NOW).text).toBe('2 sources failing')
  })
  test('no jobs loaded yet', () => {
    expect(syncHealth([], NOW).text).toBe('Checking sync…')
  })
})

describe('sourceSyncNote', () => {
  const NOW = Date.parse('2026-11-19T12:00:00Z')
  const job = (name: string, ok: boolean | null, lastOkAt: string | null) => ({
    name,
    lastRun: { finishedAt: '2026-11-19T11:55:00Z', ok },
    lastOk: lastOkAt ? { finishedAt: lastOkAt } : null,
  })

  test('nothing to say while the job is fine, running, or unknown', () => {
    expect(sourceSyncNote([job('wakatime-recent', true, '2026-11-19T11:55:00Z')], 'wakatime-recent', NOW)).toBeNull()
    expect(sourceSyncNote([job('wakatime-recent', null, '2026-11-19T10:00:00Z')], 'wakatime-recent', NOW)).toBeNull()
    expect(sourceSyncNote([], 'wakatime-recent', NOW)).toBeNull()
    expect(sourceSyncNote([job('spotify-recent', false, null)], 'wakatime-recent', NOW)).toBeNull()
  })

  test('a failing job gives the time of its last good sync', () => {
    expect(sourceSyncNote([job('wakatime-recent', false, '2026-11-19T09:00:00Z')], 'wakatime-recent', NOW)).toBe('Sync failing · last good sync 3 h ago')
    expect(sourceSyncNote([job('wakatime-recent', false, '2026-11-16T12:00:00Z')], 'wakatime-recent', NOW)).toBe('Sync failing · last good sync 3 days ago')
  })

  test('a job that never succeeded says so', () => {
    expect(sourceSyncNote([job('wakatime-recent', false, null)], 'wakatime-recent', NOW)).toBe('Sync failing · it has never synced')
  })
})

test('a page names each failing source it reads, with its last good sync', () => {
  const now = Date.parse('2026-11-19T12:00:00Z')
  const jobs = [
    { name: 'jellyfin-plays', lastRun: { ok: false }, lastOk: { finishedAt: '2026-11-19T09:00:00Z' } },
    { name: 'spotify-recent', lastRun: { ok: true }, lastOk: { finishedAt: '2026-11-19T11:30:00Z' } },
    { name: 'youtube-lengths', lastRun: { ok: false }, lastOk: null },
  ]
  expect(pageSyncNotes(jobs, { 'spotify-recent': 'Spotify', 'jellyfin-plays': 'Jellyfin', 'youtube-lengths': 'YouTube song lengths' }, now)).toEqual([
    'Jellyfin sync failing · last good sync 3 h ago',
    'YouTube song lengths sync failing · it has never synced',
  ])
  expect(pageSyncNotes(jobs, { 'spotify-recent': 'Spotify' }, now)).toEqual([])
})
