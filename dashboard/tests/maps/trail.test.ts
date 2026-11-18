import { describe, expect, it } from 'vitest'
import { trailColor, trailFeatures } from '../../app/utils/mapTrail'

// Nairobi is UTC+3, so 06:00Z is 09:00 local.
const at = (utcHour: number) => `2026-11-18T${String(utcHour).padStart(2, '0')}:00:00Z`

describe('trailColor', () => {
  it('colours by the Nairobi hour of the start', () => {
    expect(trailColor(at(6))).toBe('#7ab8ff') // 09:00
    expect(trailColor(at(8))).toBe('#c6d35c') // 11:00
    expect(trailColor(at(10))).toBe('#c6d35c') // 13:00
    expect(trailColor(at(11))).toBe('#ffb35c') // 14:00
    expect(trailColor(at(14))).toBe('#ffb35c') // 17:00
    expect(trailColor(at(15))).toBe('#ff7d8a') // 18:00
    expect(trailColor(at(21))).toBe('#7ab8ff') // 00:00 next day is before 11:00
  })
})

describe('trailFeatures', () => {
  const pts = [6, 7, 8, 9, 11].map((h, i) => ({ at: at(h), lat: -1.29 + i / 100, lon: 36.8 }))
  it('is a single uncoloured line when not colouring by time', () => {
    const f = trailFeatures(pts, false)
    expect(f).toHaveLength(1)
    expect(f[0].geometry.coordinates).toHaveLength(5)
    expect(f[0].properties.color).toBeUndefined()
  })
  it('joins consecutive segments of one colour and splits where the colour changes', () => {
    const f = trailFeatures(pts, true)
    // starts: 09:00 morning, 10:00 morning, 11:00 midday, 12:00 midday
    expect(f.map(x => x.properties.color)).toEqual(['#7ab8ff', '#c6d35c'])
    expect(f[0].geometry.coordinates).toHaveLength(3)
    expect(f[1].geometry.coordinates).toHaveLength(3)
    expect(f[1].geometry.coordinates[0]).toEqual(f[0].geometry.coordinates[2])
  })
  it('needs two points', () => {
    expect(trailFeatures(pts.slice(0, 1), true)).toEqual([])
    expect(trailFeatures([], false)).toEqual([])
  })
})
