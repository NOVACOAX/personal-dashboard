import { codingPhrase } from '../../app/utils/coding'

test("Coding's phrase reads after a duration ('4 h over the last 7 days')", () => {
  expect(codingPhrase({ preset: '7d' })).toBe('over the last 7 days')
  expect(codingPhrase({ preset: 'today' })).toBe('today')
  expect(codingPhrase({ preset: 'all' })).toBe('since 28 Jan 2026')
  expect(codingPhrase({ from: '2026-11-03', to: '2026-11-19' })).toBe('from 3 to 19 Nov 2026')
})
