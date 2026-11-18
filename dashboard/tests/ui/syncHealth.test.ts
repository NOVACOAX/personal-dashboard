import { syncHealth } from '../../app/utils/syncHealth'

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
