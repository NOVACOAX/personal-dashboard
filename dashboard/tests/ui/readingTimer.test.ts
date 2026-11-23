import { resumeStartsNewSession } from '../../shared/readingTimer'
import { fmtTimerClock, timerElapsedSec } from '../../app/utils/readingTimer'

const t = (pausedAt: string | null) => ({ startedAt: '2026-11-19T17:00:00Z', pausedAt })

test('the clock runs until now, and stands still while paused', () => {
  expect(timerElapsedSec(t(null), Date.parse('2026-11-19T17:12:34Z'))).toBe(754)
  expect(timerElapsedSec(t('2026-11-19T17:05:00Z'), Date.parse('2026-11-19T18:00:00Z'))).toBe(300)
  expect(timerElapsedSec(t(null), Date.parse('2026-11-19T16:59:00Z'))).toBe(0)
})

test('clock text', () => {
  expect(fmtTimerClock(754)).toBe('12:34')
  expect(fmtTimerClock(3725)).toBe('1:02:05')
})

test('more than 10 minutes paused starts a new session; exactly 10 continues', () => {
  expect(resumeStartsNewSession('2026-11-19T17:00:00Z', Date.parse('2026-11-19T17:10:00Z'))).toBe(false)
  expect(resumeStartsNewSession('2026-11-19T17:00:00Z', Date.parse('2026-11-19T17:10:01Z'))).toBe(true)
})

test('a timer stopped on the phone without a page opens the page box; a plain pause does not', async () => {
  const { asksForPage } = await import('../../app/utils/readingTimer')
  expect(asksForPage({ pausedAt: '2026-11-19T17:05:00Z', needsPage: true }, null)).toBe(true)
  expect(asksForPage({ pausedAt: '2026-11-19T17:05:00Z', needsPage: false }, null)).toBe(false)
  expect(asksForPage({ pausedAt: '2026-11-19T17:05:00Z', needsPage: true }, 'stop')).toBe(false)
  expect(asksForPage(null, null)).toBe(false)
})
