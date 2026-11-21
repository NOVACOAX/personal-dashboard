import { codingPhrase, codingQuery, projectPath } from '../../app/utils/coding'

test("Coding's phrase reads after a duration ('4 h over the last 7 days')", () => {
  expect(codingPhrase({ preset: '7d' })).toBe('over the last 7 days')
  expect(codingPhrase({ preset: 'today' })).toBe('today')
  expect(codingPhrase({ preset: 'all' })).toBe('since 28 Jan 2026')
  expect(codingPhrase({ from: '2026-11-03', to: '2026-11-19' })).toBe('from 3 to 19 Nov 2026')
})

test('codingQuery: a preset is sent by name (so All keeps its meaning), a custom range as days', () => {
  expect(codingQuery({ preset: 'all' })).toEqual({ range: 'all' })
  expect(codingQuery({ preset: '7d' })).toEqual({ range: '7d' })
  expect(codingQuery({ from: '2026-11-03', to: '2026-11-19' })).toEqual({ from: '2026-11-03', to: '2026-11-19' })
})

test('projectPath encodes the name once and carries the range', () => {
  expect(projectPath('a b/c', { from: '2026-11-03', to: '2026-11-19' })).toBe('/coding/projects/a%20b%2Fc?from=2026-11-03&to=2026-11-19')
  expect(projectPath('dash')).toBe('/coding/projects/dash')
  expect(projectPath('dash', { range: 'all' })).toBe('/coding/projects/dash?range=all')
})
