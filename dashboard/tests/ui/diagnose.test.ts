import { diagnose, type JobStatus } from '../../app/utils/diagnose'
import { SOURCES, HOUSEKEEPING_JOBS, sourceOfJob } from '../../shared/sources'
import { jobs } from '../../server/jobs/registry'

// Error texts as found in the server's job_run table on 2026-11-21.
const NOW = Date.parse('2026-11-21T12:00:00Z')
const minsAgo = (m: number) => new Date(NOW - m * 60_000).toISOString()

function failing(name: string, error: string, opts: { since?: number; cron?: string; manual?: boolean } = {}): JobStatus {
  const since = opts.since ?? 180
  return {
    name,
    cron: opts.cron ?? '0 * * * *',
    source: sourceOfJob(name),
    ...(opts.manual ? { manual: true } : {}),
    lastRun: { startedAt: minsAgo(1), finishedAt: minsAgo(1), ok: false, error, stats: null },
    lastOk: { finishedAt: minsAgo(since + 60) },
    failingSince: minsAgo(since),
  }
}

describe('diagnose: nothing to say', () => {
  test('a job that is fine or running', () => {
    const fine: JobStatus = { name: 'kavita-reading', cron: '* * * * *', source: 'kavita', lastRun: { startedAt: minsAgo(1), finishedAt: minsAgo(1), ok: true, error: null, stats: { saved: 3 } }, lastOk: { finishedAt: minsAgo(1) }, failingSince: null }
    expect(diagnose(fine, NOW)).toBeNull()
    expect(diagnose({ ...fine, lastRun: { ...fine.lastRun!, ok: null, finishedAt: null } }, NOW)).toBeNull()
    expect(diagnose({ ...fine, lastRun: null }, NOW)).toBeNull()
  })

  test('a restart interruption is not a failure', () => {
    const j = failing('kavita-reading', 'interrupted: server restarted')
    expect(diagnose(j, NOW)).toBeNull()
    // In Settings it is a neutral line, not a warning.
    expect(diagnose(j, NOW, { inSettings: true })).toMatchObject({ tone: 'info', title: 'Cut off by a server restart', retry: false })
  })

  test('a skip other than "not connected" is quiet', () => {
    const j: JobStatus = { ...failing('kavita-backfill', ''), lastRun: { startedAt: minsAgo(1), finishedAt: minsAgo(1), ok: true, error: null, stats: { skipped: 'already-done' } }, failingSince: null }
    expect(diagnose(j, NOW)).toBeNull()
  })

  test('a one-minute blip is quiet; five minutes warns', () => {
    expect(diagnose(failing('spotify-live', 'fetch failed', { cron: '* * * * *', since: 1 }), NOW)).toBeNull()
    expect(diagnose(failing('spotify-live', 'fetch failed', { cron: '* * * * *', since: 4 }), NOW)).toBeNull()
    expect(diagnose(failing('spotify-live', 'fetch failed', { cron: '* * * * *', since: 5 }), NOW)).toMatchObject({ title: "The server couldn't reach Spotify" })
    // An hourly job warns on its first failure.
    expect(diagnose(failing('spotify-recent', 'fetch failed', { since: 1 }), NOW)).not.toBeNull()
  })

  test('a manual job never warns on pages, only in Settings', () => {
    const j = failing('notion-books', 'fetch failed', { manual: true })
    expect(diagnose(j, NOW)).toBeNull()
    expect(diagnose(j, NOW, { inSettings: true })).toMatchObject({ title: "The server couldn't reach Notion import" })
  })
})

describe('diagnose: each kind of failure', () => {
  test('fetch failed: info for under an hour, then bad', () => {
    expect(diagnose(failing('kavita-reading', 'fetch failed', { since: 30 }), NOW)).toEqual({
      tone: 'info', title: "The server couldn't reach Kavita", action: "Check it's running and on the network", since: 'failing for 30 min',
    })
    expect(diagnose(failing('kavita-reading', 'fetch failed', { since: 180 }), NOW)).toMatchObject({ tone: 'bad', since: 'failing for 3 h' })
  })

  test('a timeout, an abort or a refused connection reads as unreachable', () => {
    for (const e of ['The operation was aborted due to timeout', 'connect ECONNREFUSED 192.168.1.10:5150', 'getaddrinfo ENOTFOUND kavita']) {
      expect(diagnose(failing('kavita-reading', e), NOW)?.title).toBe("The server couldn't reach Kavita")
    }
  })

  test('401 asks to reconnect, linking to the source in Settings', () => {
    expect(diagnose(failing('calendar-sync', 'HTTP 401: Request had invalid authentication credentials. Expected OAuth 2 access token'), NOW)).toEqual({
      tone: 'bad', title: 'The key or sign-in for Google Calendar stopped working', action: 'Reconnect it in Settings',
      link: { label: 'Reconnect in Settings', href: '/settings#google' }, since: 'failing for 3 h',
    })
    expect(diagnose(failing('spotify-recent', 'spotify:reconnect-needed'), NOW)?.title).toBe('The key or sign-in for Spotify stopped working')
  })

  test('google 403 links to the API page', () => {
    const err = 'HTTP 403: Google Calendar API has not been used in project 370698475654 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/calendar-json.googleapis.com/overview?project=370698475654 then retry.'
    expect(diagnose(failing('calendar-sync', err), NOW)).toEqual({
      tone: 'bad',
      title: 'The Google Calendar API is turned off for your Google project',
      action: 'Enable it, then try again',
      link: { label: 'Enable the Google Calendar API', href: 'https://console.developers.google.com/apis/api/calendar-json.googleapis.com/overview?project=370698475654' },
      since: 'failing for 3 h',
    })
    // A URL that isn't Google's console is never linked.
    const evil = 'HTTP 403: Google Calendar API has not been used in project 1 before. Enable it by visiting https://evil.example.com/x then retry.'
    expect(diagnose(failing('calendar-sync', evil), NOW)?.link).toBeUndefined()
    const lookalike = 'HTTP 403: Google Calendar API has not been used in project 1 before. Enable it by visiting https://console.cloud.google.com.evil.io/x then retry.'
    expect(diagnose(failing('calendar-sync', lookalike), NOW)?.link).toBeUndefined()
    expect(diagnose(failing('calendar-sync', 'HTTP 403: Google Calendar API has not been used in project 9 before. https://console.cloud.google.com/apis/library then retry'), NOW)?.link?.href)
      .toBe('https://console.cloud.google.com/apis/library')
  })

  test('another 403: the key lacks a permission, naming the path', () => {
    expect(diagnose(failing('spotify-artwork', 'spotify: HTTP 403 on /tracks?ids=4uLU6hMCjMI75M1A2tKUQC,1301WleyT98MSxVHPZCA6M'), NOW)).toEqual({
      tone: 'bad', title: 'Spotify refused: the key lacks a permission', action: "Check the key's permissions in Spotify (refused on /tracks)", since: 'failing for 3 h',
    })
    expect(diagnose(failing('immich-photos', 'HTTP 403: Forbidden'), NOW)?.action).toBe("Check the key's permissions in Immich")
  })

  test('429 is a warning with nothing to do', () => {
    expect(diagnose(failing('wakatime-recent', 'wakatime: HTTP 429: Too Many Requests'), NOW)).toMatchObject({
      tone: 'warn', title: 'WakaTime asked the dashboard to slow down', action: 'Nothing to do: it tries again on its schedule',
    })
  })

  test('5xx: the source itself failed', () => {
    expect(diagnose(failing('jellyfin-plays', 'HTTP 500: Error processing request.'), NOW)).toMatchObject({
      tone: 'bad', title: 'Jellyfin itself returned an error', action: "Check Jellyfin's logs",
    })
  })

  test('a database error is a dashboard bug', () => {
    for (const e of ['Failed query: insert into "event" ...', 'database: duplicate key value violates unique constraint "event_pkey"']) {
      expect(diagnose(failing('kavita-library', e), NOW)).toMatchObject({
        tone: 'bad', title: "The dashboard's database refused a write", action: 'This is a dashboard bug: tell Claude what the Jobs table says',
      })
    }
  })

  test('anything else quotes the error', () => {
    expect(diagnose(failing('owntracks-stays', 'd.split is not a function'), NOW)).toMatchObject({
      tone: 'bad', title: 'OwnTracks failed: d.split is not a function', action: 'Try again; if it keeps failing, check the Jobs table',
    })
    const long = 'x'.repeat(300)
    expect(diagnose(failing('owntracks-stays', long), NOW)?.title).toBe(`OwnTracks failed: ${'x'.repeat(120)}…`)
  })

  test('not configured: "Not connected yet", linking to Settings', () => {
    const j: JobStatus = { ...failing('kavita-reading', ''), lastRun: { startedAt: minsAgo(1), finishedAt: minsAgo(1), ok: true, error: null, stats: { skipped: 'not-configured' } }, failingSince: null }
    expect(diagnose(j, NOW)).toEqual({ tone: 'info', title: 'Kavita: not connected yet', action: 'Connect it in Settings', link: { label: 'Connect in Settings', href: '/settings#kavita' }, since: null, retry: false })
    for (const skipped of ['not-connected', 'no-api-key']) {
      expect(diagnose({ ...j, lastRun: { ...j.lastRun!, stats: { skipped } } }, NOW)?.title).toBe('Kavita: not connected yet')
    }
  })

  test('"since" only once it has been failing 10 minutes', () => {
    expect(diagnose(failing('spotify-recent', 'fetch failed', { since: 9 }), NOW)?.since).toBeNull()
    expect(diagnose(failing('spotify-recent', 'fetch failed', { since: 10 }), NOW)?.since).toBe('failing for 10 min')
    expect(diagnose(failing('spotify-recent', 'fetch failed', { since: 3 * 24 * 60 }), NOW)?.since).toBe('failing for 3 days')
  })
})

describe('the source registry', () => {
  test('every registry job has a source or is house-keeping', () => {
    for (const job of jobs) {
      const owners = Object.entries(SOURCES).filter(([, s]) => (s.jobs as readonly string[]).includes(job.name)).map(([id]) => id)
      if (HOUSEKEEPING_JOBS.includes(job.name)) expect(owners, job.name).toEqual([])
      else expect(owners, job.name).toHaveLength(1)
    }
  })

  test('the registry names no job that does not exist', () => {
    const names = new Set(jobs.map(j => j.name))
    for (const s of Object.values(SOURCES)) for (const j of s.jobs) expect(names.has(j), j).toBe(true)
  })

  test('sourceOfJob', () => {
    expect(sourceOfJob('calendar-sync')).toBe('google')
    expect(sourceOfJob('notion-books')).toBe('notion')
    expect(sourceOfJob('job-history-prune')).toBeNull()
    expect(sourceOfJob('nope')).toBeNull()
  })
})

describe('review fixes', () => {
  test('a run in progress does not hide an ongoing failure', () => {
    const j = failing('jellyfin-now', 'The operation was aborted due to timeout', { cron: '* * * * *', since: 60 })
    const running: JobStatus = { ...j, lastRun: { startedAt: minsAgo(0), finishedAt: null, ok: null, error: null, stats: null }, lastFinished: j.lastRun }
    expect(diagnose(running, NOW)?.title).toBe("The server couldn't reach Jellyfin")
    // Running after a good run: nothing to say.
    expect(diagnose({ ...running, lastFinished: { ...j.lastRun!, ok: true, error: null }, failingSince: null }, NOW)).toBeNull()
    // Running with nothing finished before it: nothing to say.
    expect(diagnose({ ...running, lastFinished: null }, NOW)).toBeNull()
  })

  test('a database error mentioning a timeout or abort is still a database error', () => {
    for (const e of ['database: canceling statement due to statement timeout', 'database: current transaction is aborted, commands ignored until end of transaction block']) {
      expect(diagnose(failing('kavita-library', e), NOW)?.title).toBe("The dashboard's database refused a write")
    }
  })
})
