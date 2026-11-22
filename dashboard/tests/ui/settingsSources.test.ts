import type { JobStatus } from '../../app/utils/diagnose'
import { cardDiagnosis, lastSyncText, sourceBadge } from '../../app/utils/settingsSources'
import { sourceOfJob } from '../../shared/sources'

const NOW = Date.parse('2026-11-22T12:00:00Z')
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString()
function row(name: string, run: { ok: boolean | null; error?: string; stats?: Record<string, unknown> } | null, lastOkMins: number | null, extra: Partial<JobStatus> = {}): JobStatus {
  return {
    name, cron: '0 * * * *', source: sourceOfJob(name),
    lastRun: run ? { startedAt: ago(5), finishedAt: ago(5), ok: run.ok, error: run.error ?? null, stats: run.stats ?? null } : null,
    lastOk: lastOkMins === null ? null : { finishedAt: ago(lastOkMins) },
    failingSince: run?.ok === false ? ago(180) : null,
    ...extra,
  }
}

describe('sourceBadge', () => {
  test('not connected, connected, failing, reconnect needed', () => {
    expect(sourceBadge({ configured: false, diagnosis: null })).toEqual({ label: 'Not connected', tone: 'muted' })
    expect(sourceBadge({ configured: true, diagnosis: null })).toEqual({ label: 'Connected', tone: 'good' })
    expect(sourceBadge({ configured: true, diagnosis: { tone: 'bad', title: 'x', action: 'y', since: null } })).toEqual({ label: 'Failing', tone: 'bad' })
    expect(sourceBadge({ configured: true, diagnosis: { tone: 'warn', title: 'x', action: 'y', since: null } })).toEqual({ label: 'Failing', tone: 'warn' })
    // An info line (a restart cut-off, a short outage) doesn't turn the badge.
    expect(sourceBadge({ configured: true, diagnosis: { tone: 'info', title: 'x', action: 'y', since: null } })).toEqual({ label: 'Connected', tone: 'good' })
    expect(sourceBadge({ configured: true, oauthStatus: 'reconnect-needed', diagnosis: null })).toEqual({ label: 'Reconnect needed', tone: 'bad' })
    expect(sourceBadge({ configured: true, diagnosis: { tone: 'bad', title: 'The key or sign-in for X stopped working', action: 'Reconnect it in Settings', since: null } }))
      .toEqual({ label: 'Reconnect needed', tone: 'bad' })
  })
})

describe('lastSyncText', () => {
  test('the newest good run of any of the source\'s jobs', () => {
    expect(lastSyncText([row('kavita-reading', { ok: true }, 4), row('kavita-library', { ok: true }, 90)], 'kavita', NOW)).toBe('last sync 4 min ago')
    expect(lastSyncText([row('kavita-reading', { ok: false }, 180)], 'kavita', NOW)).toBe('last sync 3 h ago')
    expect(lastSyncText([row('kavita-reading', { ok: false }, null)], 'kavita', NOW)).toBe('never synced')
    expect(lastSyncText([], 'kavita', NOW)).toBeNull()
  })
})

describe('cardDiagnosis (Settings)', () => {
  test('a restart cut-off is a neutral line here', () => {
    expect(cardDiagnosis([row('kavita-reading', { ok: false, error: 'interrupted: server restarted' }, 10)], 'kavita', NOW)?.title).toBe('Cut off by a server restart')
  })
  test('the worst job wins, as on pages', () => {
    const jobs = [row('kavita-reading', { ok: false, error: 'interrupted: server restarted' }, 10), row('kavita-library', { ok: false, error: 'HTTP 500: x' }, 10)]
    expect(cardDiagnosis(jobs, 'kavita', NOW)?.title).toBe('Kavita itself returned an error')
  })
  test('a manual job\'s failure shows here', () => {
    expect(cardDiagnosis([row('notion-books', { ok: false, error: 'HTTP 500: x' }, 10, { manual: true })], 'notion', NOW)?.title).toBe('Notion import itself returned an error')
  })
})

describe('notionReportLines', () => {
  test('the last import, in words', async () => {
    const { notionReportLines } = await import('../../app/utils/settingsSources')
    expect(notionReportLines({ added: ['A', 'B'], merged: ['The Alchemist'], notes: 6, highlights: 34, coversFromOpenLibrary: 4, coversFromNotion: 4, unknownToOpenLibrary: ['A'] })).toEqual([
      'Added 2 books (A, B); merged 1 (The Alchemist).',
      '6 notes and 34 highlights; covers: 4 from Open Library, 4 from Notion.',
      "Open Library didn't know: A.",
    ])
    expect(notionReportLines({ added: [], merged: [], notes: 0, highlights: 0, coversFromOpenLibrary: 0, coversFromNotion: 0, unknownToOpenLibrary: [] })).toEqual(['Nothing new: every book was already here.'])
    expect(notionReportLines({ skipped: 'no-snapshot' })).toEqual(['No Notion snapshot on the server to import.'])
    expect(notionReportLines(null)).toEqual([])
  })
})

describe('jobResult (the Jobs table)', () => {
  test('a failed run never reads "ok", even when it is too short to warn about', async () => {
    const { jobResult } = await import('../../app/utils/settingsSources')
    const blip = row('spotify-live', { ok: false, error: 'fetch failed' }, 2, { cron: '* * * * *', failingSince: ago(2) })
    expect(jobResult(blip, NOW)).toEqual({ tone: 'muted', title: 'Failed; it tries again within a minute', action: null })
    expect(jobResult(row('kavita-reading', { ok: true }, 2), NOW)).toEqual({ tone: 'good', title: 'ok', action: null })
    expect(jobResult(row('kavita-reading', { ok: false, error: 'HTTP 500: x' }, 2), NOW)).toEqual({ tone: 'bad', title: 'Kavita itself returned an error · failing for 3 h', action: "Check Kavita's logs" })
    expect(jobResult(row('kavita-reading', null, null), NOW)).toEqual({ tone: 'muted', title: 'Never ran', action: null })
    expect(jobResult(row('kavita-reading', { ok: null }, 2), NOW)).toEqual({ tone: 'muted', title: 'Running…', action: null })
  })
})

test('cardDiagnosis names the failing jobs', async () => {
  const { cardJobs } = await import('../../app/utils/settingsSources')
  expect(cardJobs([row('kavita-reading', { ok: true }, 2), row('kavita-library', { ok: false, error: 'x' }, 2)], 'kavita')).toEqual(['kavita-library'])
})
