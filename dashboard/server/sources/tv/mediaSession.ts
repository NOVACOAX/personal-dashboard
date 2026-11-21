/** One app's media session on the TV, from `dumpsys media_session` (Android 14, checked 2026-11-21). */
export type MediaSession = {
  pkg: string
  active: boolean
  state: 'playing' | 'paused' | 'stopped' | 'other'
  positionMs: number | null
  title: string | null
  subtitle: string | null
}

const STATES: Record<string, MediaSession['state']> = { PLAYING: 'playing', PAUSED: 'paused', STOPPED: 'stopped', NONE: 'stopped' }

/**
 * Every session in the dump. Its metadata line reads `description=<title>, <subtitle>, <description>`: split from
 * the right, the last part (often `null`) is dropped, the one before is the subtitle (YouTube: the channel), the
 * rest is the title, so a title containing ", " survives.
 */
export function parseMediaSessions(dump: string): MediaSession[] {
  const out: MediaSession[] = []
  let cur: MediaSession | null = null
  for (const raw of dump.split('\n')) {
    const line = raw.trim()
    const pkg = /^package=(\S+)/.exec(line)
    if (pkg) {
      cur = { pkg: pkg[1]!, active: false, state: 'other', positionMs: null, title: null, subtitle: null }
      out.push(cur)
      continue
    }
    if (!cur) continue
    const active = /^active=(true|false)/.exec(line)
    if (active) cur.active = active[1] === 'true'
    const state = /^state=PlaybackState \{state=([A-Z_]+)\(\d+\), position=(-?\d+)/.exec(line)
    if (state) {
      cur.state = STATES[state[1]!] ?? 'other'
      cur.positionMs = Number(state[2])
    }
    const meta = /^metadata:.*?description=(.*)$/.exec(line)
    if (meta) {
      const parts = meta[1]!.split(', ')
      if (parts.length >= 3) {
        parts.pop()
        const sub = parts.pop()!.trim()
        cur.subtitle = sub && sub !== 'null' ? sub : null
        cur.title = parts.join(', ').trim() || null
      } else if (parts[0] && parts[0] !== 'null') {
        cur.title = parts[0].trim()
      }
    }
  }
  return out
}
