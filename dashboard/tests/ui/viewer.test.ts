import { stepIndex } from '../../app/utils/viewer'

test('steps one at a time and stops at the ends (no wrap)', () => {
  expect(stepIndex(0, -1, 5)).toBe(0)
  expect(stepIndex(4, 1, 5)).toBe(4)
  expect(stepIndex(2, 1, 5)).toBe(3)
  expect(stepIndex(2, -1, 5)).toBe(1)
})

test('one item or none stays put', () => {
  expect(stepIndex(0, 1, 1)).toBe(0)
  expect(stepIndex(0, -1, 0)).toBe(0)
})

test('an index outside the set is pulled back in', () => {
  expect(stepIndex(9, -1, 5)).toBe(3)
  expect(stepIndex(-3, 1, 5)).toBe(1)
})

describe('viewerSet (what open(ids, index) shows)', () => {
  test('opens on the item asked for', async () => {
    const { viewerSet } = await import('../../app/utils/viewer')
    expect(viewerSet(['a', 'b', 'c'], 1)).toEqual({ ids: ['a', 'b', 'c'], index: 1 })
  })
  test('duplicates are dropped and the index follows the item', async () => {
    const { viewerSet } = await import('../../app/utils/viewer')
    expect(viewerSet(['a', 'b', 'a', 'c'], 3)).toEqual({ ids: ['a', 'b', 'c'], index: 2 })
    expect(viewerSet(['a', 'b', 'a', 'c'], 2)).toEqual({ ids: ['a', 'b', 'c'], index: 0 })
  })
  test('an index past either end is clamped; an empty set is null', async () => {
    const { viewerSet } = await import('../../app/utils/viewer')
    expect(viewerSet(['a', 'b'], 9)).toEqual({ ids: ['a', 'b'], index: 1 })
    expect(viewerSet(['a', 'b'], -2)).toEqual({ ids: ['a', 'b'], index: 0 })
    expect(viewerSet([], 0)).toBeNull()
  })
})

describe('info panel text', () => {
  test('fmtBytes', async () => {
    const { fmtBytes } = await import('../../app/utils/viewer')
    expect(fmtBytes(2_345_678)).toBe('2.3 MB')
    expect(fmtBytes(845_000)).toBe('845 KB')
    expect(fmtBytes(1_250_000_000)).toBe('1.25 GB')
    expect(fmtBytes(512)).toBe('512 B')
  })
  test('fmtDuration', async () => {
    const { fmtDuration } = await import('../../app/utils/viewer')
    expect(fmtDuration(42)).toBe('0:42')
    expect(fmtDuration(65.5)).toBe('1:06')
    expect(fmtDuration(3725)).toBe('1:02:05')
  })
})

test('reopening the viewer forgets failed info lookups (Immich may be back) but keeps the ones that worked', async () => {
  const { forgetFailures } = await import('../../app/utils/viewer')
  const m = new Map<string, { id: string } | { error: string }>([['a', { id: 'a' }], ['b', { error: 'Immich is not connected' }]])
  forgetFailures(m)
  expect([...m.keys()]).toEqual(['a'])
})
