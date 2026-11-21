import { tvStatusLine } from '../../app/utils/tv'

const at = '2026-11-21T07:05:00.000Z' // 10:05 in Nairobi

test('the TV row says what to do for each state', () => {
  expect(tvStatusLine(null)).toEqual({ tone: 'muted', text: 'Not checked yet: the first check runs within the hour.' })
  expect(tvStatusLine({ state: 'ok', at })).toEqual({ tone: 'good', text: 'connected · checked 10:05' })
  expect(tvStatusLine({ state: 'unauthorized', at })).toEqual({ tone: 'bad', text: 'Allow this server on the TV: a prompt shows on the TV screen; tick "Always allow".' })
  expect(tvStatusLine({ state: 'unreachable', at })).toEqual({ tone: 'muted', text: 'not reachable (off or asleep) · last tried 10:05' })
  expect(tvStatusLine({ state: 'missing', at }).tone).toBe('bad')
  expect(tvStatusLine({ state: 'failed', at }).text).toBe('adb failed · last tried 10:05')
})
