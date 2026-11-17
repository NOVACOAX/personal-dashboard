import type { Play } from './plays'

export type Sample = {
  isPlaying: boolean
  progressMs: number
  uri: string
  type: 'track' | 'episode'
  name: string
  artists: { uri: string; name: string }[]
  album: string | null
  durationMs: number
  deviceType: string | null
}

export type LiveState = {
  uri: string
  meta: Omit<Sample, 'isPlaying' | 'progressMs'>
  startedAt: number
  lastSeenAt: number
  lastProgressMs: number
  playedMs: number
}

const GAP = 5 * 60_000
const SEEK_TOLERANCE = 5_000
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

function close(state: LiveState, playedMs: number, endAt: number): Play {
  return {
    origin: 'live',
    uri: state.meta.uri,
    type: state.meta.type,
    name: state.meta.name,
    artists: state.meta.artists,
    album: state.meta.album,
    endAt: new Date(endAt),
    msPlayed: playedMs,
    extra: state.meta.deviceType ? { deviceType: state.meta.deviceType } : undefined,
  }
}

/** One poll of "currently playing" → the next state, plus a finished play if one just ended. */
export function advancePlayback(state: LiveState | null, sample: Sample | null, now: number): { state: LiveState | null; closed: Play | null } {
  let closed: Play | null = null
  if (state && now - state.lastSeenAt > GAP) {
    closed = close(state, state.playedMs, state.lastSeenAt)
    state = null
  }
  if (!sample || !sample.isPlaying) {
    if (state) closed = close(state, state.playedMs, state.lastSeenAt)
    return { state: null, closed }
  }
  if (state && sample.uri === state.uri && sample.progressMs >= state.lastProgressMs - SEEK_TOLERANCE) {
    const playedMs = state.playedMs + clamp(sample.progressMs - state.lastProgressMs, 0, now - state.lastSeenAt)
    return { state: { ...state, playedMs, lastProgressMs: sample.progressMs, lastSeenAt: now }, closed }
  }
  if (state) {
    const tail = clamp(state.meta.durationMs - state.lastProgressMs, 0, now - sample.progressMs - state.lastSeenAt)
    closed = close(state, state.playedMs + tail, state.lastSeenAt + tail)
  }
  const { isPlaying: _p, progressMs, ...meta } = sample
  return {
    state: { uri: sample.uri, meta, startedAt: now - progressMs, lastSeenAt: now, lastProgressMs: progressMs, playedMs: progressMs },
    closed,
  }
}
