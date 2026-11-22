import { heatMode } from '../../app/utils/screenHeat'

test('heatMode switches to weeks only past 31 days, both ends counted', () => {
  expect(heatMode('2026-10-22', '2026-11-21')).toBe('hours') // 31 days
  expect(heatMode('2026-10-21', '2026-11-21')).toBe('weeks') // 32 days
  expect(heatMode('2026-11-21', '2026-11-21')).toBe('hours')
})
