import type { NewEvent } from '../../events/store'
import { upsertEvents } from '../../events/store'
import { AdbError, adbShell } from '../../lib/adb'
import { defineJob } from '../../jobs/runner'
import { getSetting, setSetting } from '../../settings/store'
import { TV_NAME, getTvSettings } from '../../settings/tv'
import type { NowItem } from '../../../shared/types/now'
import { parseMediaSessions } from './mediaSession'

export const YOUTUBE_TV_APP = 'com.google.android.youtube.tv'
const STEP_CAP_SEC = 90
const GONE_MS = 3 * 60_000
const MIN_SPAN_SEC = 10
const BACKOFF_MS = 10 * 60_000

export type TvSample = { title: string; channel: string | null; state: 'playing' | 'paused' | 'stopped' | 'other'; positionMs: number | null }
/** The span open now. `lastSampleAt`: the last minute it was sampled (playing or not), what a step is measured from. */
export type TvYoutubeState = { title: string; channel: string | null; startedAt: string; lastPlayingAt: string; lastSampleAt: string; seconds: number; positionMs: number | null }
export type TvNow = { item: NowItem | null; at: string }

function toEvent(s: TvYoutubeState): NewEvent | null {
  if (s.seconds < MIN_SPAN_SEC) return null
  const startAt = new Date(s.startedAt)
  return {
    source: 'youtube', kind: 'watch', startAt, endAt: new Date(s.lastPlayingAt), device: 'tv', externalId: `tv:${startAt.getTime()}`,
    // No video id and no owner yet: the Takeout match (youtube-derive) makes it the user's.
    data: { title: s.title, channel: s.channel, seconds: Math.round(s.seconds), device: 'tv', origin: 'tv', owner: null },
  }
}

/**
 * One minute's sample of the YouTube app on the TV. A playing sample of the same title adds the time since the last
 * sample (at most 90 s); another title closes the span and opens a new one; paused or missing adds nothing; three
 * minutes without playing closes it at the last minute it was seen playing (never "now"). Spans under 10 s are dropped.
 */
export function advanceTvYoutube(prev: TvYoutubeState | null, sample: TvSample | null, at: Date): { state: TvYoutubeState | null; closed: NewEvent[] } {
  const iso = at.toISOString()
  const closed: NewEvent[] = []
  const close = (s: TvYoutubeState) => { const e = toEvent(s); if (e) closed.push(e) }
  if (sample?.state === 'playing' && sample.title) {
    if (prev && prev.title === sample.title) {
      const step = Math.min(STEP_CAP_SEC, Math.max(0, (at.getTime() - Date.parse(prev.lastSampleAt)) / 1000))
      return { state: { ...prev, channel: sample.channel ?? prev.channel, lastPlayingAt: iso, lastSampleAt: iso, seconds: prev.seconds + step, positionMs: sample.positionMs }, closed }
    }
    if (prev) close(prev)
    return { state: { title: sample.title, channel: sample.channel, startedAt: iso, lastPlayingAt: iso, lastSampleAt: iso, seconds: 0, positionMs: sample.positionMs }, closed }
  }
  if (!prev) return { state: null, closed }
  if (at.getTime() - Date.parse(prev.lastPlayingAt) >= GONE_MS) {
    close(prev)
    return { state: null, closed }
  }
  return { state: { ...prev, lastSampleAt: iso }, closed }
}

type Shell = (address: string, cmd: string[]) => Promise<string>

/**
 * Each minute: what the TV's YouTube app plays (`dumpsys media_session`, one adb call). It feeds "Now watching"
 * (`tv.now`) and, as spans close, `youtube/watch` events. An unreachable TV is not asked again for 10 minutes.
 */
export function makeTvYoutube({ shell = (address: string, cmd: string[]) => adbShell(address, cmd, { timeoutMs: 10_000 }) }: { shell?: Shell } = {}) {
  return defineJob({
    name: 'tv-youtube',
    cron: '* * * * *',
    async run({ db, now }) {
      const at = now()
      const prev = await getSetting<TvYoutubeState>(db, 'tv.youtube')
      const save = async (sample: TvSample | null, prevNow: TvNow | null) => {
        const r = advanceTvYoutube(prev, sample, at)
        if (r.closed.length) await upsertEvents(db, r.closed)
        await setSetting(db, 'tv.youtube', r.state)
        await setSetting(db, 'tv.now', { item: nowItem(sample, at, prevNow), at: at.toISOString() } satisfies TvNow)
        return r
      }
      const backoff = await getSetting<string>(db, 'tv.youtubeBackoffUntil')
      const prevNow = await getSetting<TvNow>(db, 'tv.now')
      if (backoff && Date.parse(backoff) > at.getTime()) {
        await save(null, prevNow)
        return { skipped: 'tv-backoff' }
      }
      let dump: string
      try {
        dump = await shell((await getTvSettings(db)).address, ['dumpsys', 'media_session'])
      } catch (err) {
        if (!(err instanceof AdbError)) throw err
        if (err.kind === 'unreachable') await setSetting(db, 'tv.youtubeBackoffUntil', new Date(at.getTime() + BACKOFF_MS).toISOString())
        await save(null, prevNow)
        return { skipped: `tv-${err.kind}` }
      }
      const yt = parseMediaSessions(dump).find(s => s.pkg === YOUTUBE_TV_APP)
      const sample = yt?.title ? { title: yt.title, channel: yt.subtitle, state: yt.state, positionMs: yt.positionMs } : null
      const r = await save(sample, prevNow)
      return { playing: sample?.state === 'playing', open: Boolean(r.state), closed: r.closed.length }
    },
  })
}

/** What "Now watching" shows for the TV's YouTube: the title, the channel, the TV, its position. */
function nowItem(sample: TvSample | null, at: Date, prev: TvNow | null): NowItem | null {
  if (!sample || (sample.state !== 'playing' && sample.state !== 'paused')) return null
  const playing = sample.state === 'playing'
  const was = prev?.item?.title === sample.title ? prev.item : null
  return {
    source: 'youtube', kind: 'youtube', title: sample.title, subtitle: sample.channel, image: null, isPlaying: playing,
    progressMs: sample.positionMs ?? 0, durationMs: null, device: TV_NAME, client: 'YouTube', sampledAt: at.toISOString(), link: null,
    pausedSince: playing ? null : was?.pausedSince ?? at.toISOString(),
  }
}

export const tvYoutube = makeTvYoutube()
