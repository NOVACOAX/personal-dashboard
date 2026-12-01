import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Timeline's source chips are UiToggles, which render through reka-ui's Primitive. After a client-side
// navigation Vue doesn't put the page's scope attribute (data-v-…) on that button, so a scoped `.chip { … }`
// rule never reaches it: the chips lose `flex: none` and their 44px height and squash to 32px squares on a
// phone, with the labels spilling over each other. The page's own `.chips` row does carry the attribute,
// so every chip rule has to go through it with :deep().
const file = readFileSync(resolve(__dirname, '../../app/pages/timeline.vue'), 'utf8')
const style = file.slice(file.indexOf('<style')).replace(/\/\*[\s\S]*?\*\//g, '')
const selectors = [...style.matchAll(/([^{}]+)\{/g)]
  .flatMap(m => m[1]!.split(/,(?![^(]*\))/).map(s => s.trim()))
  .filter(s => s && !s.startsWith('@') && !s.startsWith('<'))

describe('Timeline source chips', () => {
  const chipRules = selectors.filter(s => /\.chip(?![-\w])/.test(s))

  test('there are chip rules to check', () => { expect(chipRules.length).toBeGreaterThan(0) })

  test('every chip rule reaches the toggle through .chips :deep()', () => {
    expect(chipRules.filter(s => !/^\.chips\s+:deep\(\.chip(?![-\w])/.test(s))).toEqual([])
  })

  test('chips never shrink below their label, at any width', () => {
    const outsideMedia = style.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
    expect(outsideMedia).toMatch(/\.chips\s+:deep\(\.chip\)\s*\{[^}]*flex:\s*none/)
  })
})
