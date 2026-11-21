import { CodingSpanQuery, codingSpan } from '../../../server/insights/coding/range'

const today = '2026-11-21'
const span = (q: Record<string, string>) => codingSpan(CodingSpanQuery.parse(q), today)

test('a custom range is compared with the equal span just before it', () => {
  expect(span({ from: '2026-11-03', to: '2026-11-19' })).toEqual({ from: '2026-11-03', to: '2026-11-19', prevFrom: '2026-10-17', prevTo: '2026-11-02', all: false })
})

test('presets as before; nothing given is 7 days', () => {
  expect(span({ range: '7d' })).toEqual({ from: '2026-11-15', to: today, prevFrom: '2026-11-08', prevTo: '2026-11-14', all: false })
  expect(span({})).toEqual(span({ range: '7d' }))
  expect(span({ range: 'all' })).toMatchObject({ from: '2026-01-28', to: today, all: true })
})

test('?from&to wins over ?range', () => {
  expect(span({ range: 'all', from: '2026-11-03', to: '2026-11-19' })).toMatchObject({ from: '2026-11-03', all: false })
})

test('a custom range must be in order and at most 400 days', () => {
  expect(CodingSpanQuery.safeParse({ from: '2025-01-01', to: '2026-11-21' }).success).toBe(false)
  expect(CodingSpanQuery.safeParse({ from: '2026-11-19', to: '2026-11-03' }).success).toBe(false)
  expect(CodingSpanQuery.safeParse({ from: 'x', to: '2026-11-03' }).success).toBe(false)
  expect(CodingSpanQuery.safeParse({ range: 'nope' }).success).toBe(false)
})
