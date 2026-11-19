import { PALETTE, slotColor } from '../../app/utils/palette'

test('slotColor maps slots to the validated palette in order and null to Other', () => {
  expect(slotColor(0, false)).toBe('#2a78d6')
  expect(slotColor(0, true)).toBe('#3987e5')
  expect(slotColor(7, true)).toBe('#e66767')
  expect(slotColor(null, false)).toBe('var(--c-screen)')
  expect(slotColor(null, true)).toBe('var(--c-screen)')
  expect(PALETTE.map(p => p.light)).toEqual(['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'])
  expect(PALETTE.map(p => p.dark)).toEqual(['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c', '#9085e9', '#e66767'])
})

test('a slot outside 0..7 is Other', () => {
  expect(slotColor(8, false)).toBe('var(--c-screen)')
  expect(slotColor(-1, true)).toBe('var(--c-screen)')
})
