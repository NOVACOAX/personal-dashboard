import type { Play, PlayArt } from './plays'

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
  deviceName?: string | null
  art?: PlayArt
}

/** The latest poll, kept for `/api/now` (pages read this, never Spotify). */
export type SpotifyNow = { sample: Sample | null; at: string; pausedSince?: string | null }

export type LiveState = {
  uri: string
  meta: Omit<Sample, 'isPlaying' | 'progressMs'>
  startedAt: number
  /** Last time the track was seen *playing* (not updated while paused). */
  lastSeenAt: number
  lastProgressMs: number
  playedMs: number
  /** The play was already saved; kept only so resuming the same track doesn't count that part again. */
  ended?: boolean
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
    art: state.meta.art,
  }
}

const ended = (state: LiveState): LiveState => ({ ...state, ended: true, playedMs: 0 })

/**
 * One poll of "currently playing" → the next state, plus a finished play if one just ended.
 * - A pause keeps the play open; a pause (or outage) longer than 5 min closes it.
 * - After a close, resuming the same track further along counts only the new part.
 * - Nothing playing at all (stopped) closes the play.
 */
export function advancePlayback(state: LiveState | null, sample: Sample | null, now: number): { state: LiveState | null; closed: Play | null } {
  let closed: Play | null = null
  const open = (s: LiveState | null): s is LiveState => Boolean(s && !s.ended)

  if (open(state) && now - state.lastSeenAt > GAP) {
    closed = close(state, state.playedMs, state.lastSeenAt)
    state = ended(state)
  }
  if (!sample) {
    if (open(state)) closed = close(state, state.playedMs, state.lastSeenAt)
    return { state: null, closed }
  }
  if (!sample.isPlaying) {
    if (open(state) && sample.uri !== state.uri) {
      closed = close(state, state.playedMs, state.lastSeenAt)
      return { state: null, closed }
    }
    return { state, closed } // paused: keep the open play (or the carry) as is
  }
  if (open(state) && sample.uri === state.uri && sample.progressMs >= state.lastProgressMs - SEEK_TOLERANCE) {
    const playedMs = state.playedMs + clamp(sample.progressMs - state.lastProgressMs, 0, now - state.lastSeenAt)
    return { state: { ...state, playedMs, lastProgressMs: sample.progressMs, lastSeenAt: now }, closed }
  }
  if (open(state)) {
    const tail = clamp(state.meta.durationMs - state.lastProgressMs, 0, now - sample.progressMs - state.lastSeenAt)
    closed = close(state, state.playedMs + tail, state.lastSeenAt + tail)
    state = null
  }
  const carry = state?.ended && state.uri === sample.uri && sample.progressMs >= state.lastProgressMs - SEEK_TOLERANCE
    ? state.lastProgressMs
    : 0
  const playedMs = Math.max(0, sample.progressMs - carry)
  const { isPlaying: _p, progressMs, ...meta } = sample
  return {
    state: { uri: sample.uri, meta, startedAt: now - playedMs, lastSeenAt: now, lastProgressMs: progressMs, playedMs },
    closed,
  }
}
