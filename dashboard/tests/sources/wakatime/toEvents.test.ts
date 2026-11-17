import { durationsToEvents } from '../../../server/sources/wakatime/toEvents'

test('durations become coding events with stable ids', () => {
  const ev = durationsToEvents('2026-11-17', [{ project: 'watch-hack', time: 1794900000, duration: 1200 }])
  expect(ev).toHaveLength(1)
  expect(ev[0]).toMatchObject({
    source: 'wakatime', kind: 'coding', externalId: '2026-11-17:watch-hack:1794900000',
    startAt: new Date(1794900000_000), endAt: new Date(1794901200_000), data: { project: 'watch-hack' },
  })
})
