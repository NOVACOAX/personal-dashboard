import { pageDiagnoses, sourceSyncNote, syncHealth } from '../../app/utils/syncHealth'
import type { JobStatus } from '../../app/utils/diagnose'
import { sourceOfJob } from '../../shared/sources'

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
  test('a restart interruption or a minute job\'s blip is not "failing"', () => {
    const at = new Date(NOW - 60_000).toISOString()
    const restart = { name: 'kavita-reading', cron: '0 * * * *', lastRun: { ok: false, finishedAt: at, startedAt: at, error: 'interrupted: server restarted' } }
    const blip = { name: 'spotify-live', cron: '* * * * *', lastRun: { ok: false, finishedAt: at, startedAt: at, error: 'fetch failed' }, failingSince: at }
    expect(syncHealth([ok(2), restart, blip], NOW).warn).toBe(false)
    // A manual job's failure belongs to Imports, not the sidebar.
    expect(syncHealth([ok(2), { ...restart, manual: true, lastRun: { ...restart.lastRun, error: 'fetch failed' } }], NOW).warn).toBe(false)
  })
  test('a failing job stays failing while its next run is in progress', () => {
    const at = new Date(NOW - 120 * 60_000).toISOString()
    const job = { name: 'kavita-reading', cron: '0 * * * *', lastRun: { ok: null, finishedAt: null, startedAt: new Date(NOW).toISOString() }, failingSince: at,
      lastFinished: { ok: false, finishedAt: at, startedAt: at, error: 'fetch failed' } }
    expect(syncHealth([ok(2), job], NOW)).toEqual({ warn: true, text: '1 source failing' })
  })
  test('no jobs loaded yet', () => {
    expect(syncHealth([], NOW).text).toBe('Checking sync…')
  })
})


const NOW2 = Date.parse('2026-11-19T12:00:00Z')
const ago2 = (m: number) => new Date(NOW2 - m * 60_000).toISOString()
function row(name: string, run: { ok: boolean | null; error?: string; stats?: Record<string, unknown> } | null, lastOkMins: number | null, failingMins: number | null = 180): JobStatus {
  return {
    name, cron: '0 * * * *', source: sourceOfJob(name),
    lastRun: run ? { startedAt: ago2(5), finishedAt: run.ok === null ? null : ago2(5), ok: run.ok, error: run.error ?? null, stats: run.stats ?? null } : null,
    lastOk: lastOkMins === null ? null : { finishedAt: ago2(lastOkMins) },
    failingSince: run?.ok === false && failingMins !== null ? ago2(failingMins) : null,
  }
}

describe('sourceSyncNote (a Today card\'s line)', () => {
  test('nothing to say while the source is fine, running, or unknown', () => {
    expect(sourceSyncNote([row('wakatime-recent', { ok: true }, 5)], 'wakatime', NOW2)).toBeNull()
    expect(sourceSyncNote([row('wakatime-recent', { ok: null }, 120)], 'wakatime', NOW2)).toBeNull()
    expect(sourceSyncNote([], 'wakatime', NOW2)).toBeNull()
    expect(sourceSyncNote([row('spotify-recent', { ok: false, error: 'fetch failed' }, null)], 'wakatime', NOW2)).toBeNull()
  })

  test('a failing source says what is wrong and when it last synced well', () => {
    expect(sourceSyncNote([row('kavita-reading', { ok: false, error: 'fetch failed' }, 180)], 'kavita', NOW2)).toBe("The server couldn't reach Kavita · last good sync 3 h ago")
    expect(sourceSyncNote([row('wakatime-recent', { ok: false, error: 'HTTP 500: x' }, 3 * 24 * 60)], 'wakatime', NOW2)).toBe('WakaTime itself returned an error · last good sync 3 days ago')
  })

  test('a source that never synced says so; one not connected says only that', () => {
    expect(sourceSyncNote([row('wakatime-recent', { ok: false, error: 'HTTP 401: no' }, null)], 'wakatime', NOW2)).toBe('The key or sign-in for WakaTime stopped working · it has never synced')
    expect(sourceSyncNote([row('kavita-reading', { ok: true, stats: { skipped: 'not-configured' } }, 5)], 'kavita', NOW2)).toBe('Kavita: not connected yet')
  })
})

describe('pageDiagnoses', () => {
  test('one row per source with a diagnosis, in the order the page gives', () => {
    const jobs = [
      row('jellyfin-plays', { ok: false, error: 'fetch failed' }, 180),
      row('spotify-recent', { ok: true }, 30),
      row('youtube-lengths', { ok: false, error: 'HTTP 403: quota' }, null),
    ]
    expect(pageDiagnoses(jobs, ['spotify', 'youtube', 'jellyfin'], NOW2).map(r => [r.source, r.d.title])).toEqual([
      ['youtube', 'YouTube refused: the key lacks a permission'],
      ['jellyfin', "The server couldn't reach Jellyfin"],
    ])
    expect(pageDiagnoses(jobs, ['spotify'], NOW2)).toEqual([])
  })

  test('the worst job\'s diagnosis wins', () => {
    const jobs = [
      row('kavita-reading', { ok: false, error: 'wakatime: HTTP 429: Too Many Requests' }, 30),
      row('kavita-library', { ok: false, error: 'HTTP 500: boom' }, 30),
    ]
    expect(pageDiagnoses(jobs, ['kavita'], NOW2)[0]!.d.title).toBe('Kavita itself returned an error')
  })

  test('a tie goes to the job named first in the registry', () => {
    const jobs = [
      row('kavita-library', { ok: false, error: 'HTTP 500: boom' }, 30),
      row('kavita-reading', { ok: false, error: 'd.split is not a function' }, 30),
    ]
    expect(pageDiagnoses(jobs, ['kavita'], NOW2)[0]!.d.title).toBe('Kavita failed: d.split is not a function')
  })
})

test('pageDiagnoses names the failing jobs, so Try again runs only those', () => {
  const jobs = [
    row('immich-photos', { ok: false, error: 'fetch failed' }, 180),
    row('immich-people', { ok: true }, 30),
    row('immich-resync', { ok: false, error: 'HTTP 500: x' }, 3000),
  ]
  expect(pageDiagnoses(jobs, ['immich'], NOW2)[0]!.jobs).toEqual(['immich-photos', 'immich-resync'])
})
