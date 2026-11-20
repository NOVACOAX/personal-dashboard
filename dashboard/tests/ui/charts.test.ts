import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DONUT_RADIUS, PIE_RADIUS } from '../../app/utils/charts'

const pct = (s: string) => Number.parseFloat(s)
const src = (f: string) => readFileSync(resolve(__dirname, '../../app/components', f), 'utf8')

test('the donut ring is at least 1.5× the old 52%–78% ring', () => {
  expect(pct(DONUT_RADIUS[1]) - pct(DONUT_RADIUS[0])).toBeGreaterThanOrEqual(1.5 * (78 - 52))
})

test('a pie is a full disc with the donut’s outer edge', () => {
  expect(PIE_RADIUS).toEqual(['0%', DONUT_RADIUS[1]])
})

test.each(['coding/Donut.vue', 'music/GenrePie.vue'])('%s uses the shared radii, no literal ones', (f) => {
  const s = src(f)
  expect(s).toMatch(/DONUT_RADIUS/)
  expect(s).not.toMatch(/radius:\s*[^,\n]*\[\s*'\d+%'/)
})
