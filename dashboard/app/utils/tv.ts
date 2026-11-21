import { fmtClock } from './format'

export type TvStatusView = { state: 'ok' | 'missing' | 'unreachable' | 'unauthorized' | 'failed'; at: string }

/** Settings → Screen time's TV line. */
export function tvStatusLine(s: TvStatusView | null): { tone: 'good' | 'bad' | 'muted'; text: string } {
  if (!s) return { tone: 'muted', text: 'Not checked yet: the first check runs within the hour.' }
  const when = fmtClock(s.at)
  switch (s.state) {
    case 'ok': return { tone: 'good', text: `connected · checked ${when}` }
    case 'unauthorized': return { tone: 'bad', text: 'Allow this server on the TV: a prompt shows on the TV screen; tick "Always allow".' }
    case 'unreachable': return { tone: 'muted', text: `not reachable (off or asleep) · last tried ${when}` }
    case 'missing': return { tone: 'bad', text: 'adb is missing from the server image; redeploy.' }
    default: return { tone: 'bad', text: `adb failed · last tried ${when}` }
  }
}
