import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const css = (name: string) => readFileSync(resolve(__dirname, '../../app/assets/css', name), 'utf8')

// shadcn variable → the dashboard token it must point at (so the three theme blocks in tokens.css drive it)
const MAP: Record<string, string> = {
  background: 'bg', foreground: 'text',
  card: 'panel', 'card-foreground': 'text', popover: 'panel', 'popover-foreground': 'text',
  primary: 'brand', 'primary-foreground': 'brand-text',
  secondary: 'hover', 'secondary-foreground': 'text', accent: 'hover', 'accent-foreground': 'text',
  muted: 'panel2', 'muted-foreground': 'text-muted', destructive: 'bad',
  border: 'line', input: 'line2', ring: 'brand',
  'chart-1': 'cat-1', 'chart-2': 'cat-2', 'chart-3': 'cat-3', 'chart-4': 'cat-4', 'chart-5': 'cat-5',
}

/** Declarations of `--name: value` inside the first block opened by `selector {`. */
function block(text: string, selector: string): string {
  const at = text.indexOf(`${selector} {`)
  if (at < 0) return ''
  let depth = 0
  for (let i = text.indexOf('{', at); i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return text.slice(text.indexOf('{', at) + 1, i)
  }
  return ''
}

describe('tailwind.css', () => {
  const tw = css('tailwind.css')

  test('declares the layer order (legacy between base and components) and imports Tailwind', () => {
    // The order statement must come first: a layer is ranked where it is first named.
    expect(tw.trimStart().startsWith('@layer theme, base, legacy, components, utilities;')).toBe(true)
    expect(tw).toContain('@import "tailwindcss"')
    expect(tw.indexOf('@layer theme, base, legacy')).toBeLessThan(tw.indexOf('@import "tailwindcss"'))
  })

  test('the dark variant follows data-theme=dark and the system unless light is forced', () => {
    const v = tw.slice(tw.indexOf('@custom-variant dark'))
    expect(v).toMatch(/\[data-theme=["']?dark["']?\]/)
    expect(v).toMatch(/prefers-color-scheme:\s*dark/)
    expect(v).toMatch(/:not\(\[data-theme=["']?light["']?\]\)/)
  })

  test('every shadcn variable points at a dashboard token, never a literal colour', () => {
    const root = block(tw, ':root')
    for (const [name, token] of Object.entries(MAP)) {
      expect(root, `--${name}`).toMatch(new RegExp(`--${name}:\\s*var\\(--${token}\\);`))
    }
    expect(root).toMatch(/--radius:\s*10px;/)
  })

  test('each token shadcn reads is set in all three theme blocks of tokens.css', () => {
    const tokens = css('tokens.css')
    const light = block(tokens, ':root')
    const sysDark = block(tokens, ':root:not([data-theme="light"])')
    const forcedDark = block(tokens, ':root[data-theme="dark"]')
    for (const token of new Set(Object.values(MAP))) {
      for (const [label, b] of [['light', light], ['system dark', sysDark], ['forced dark', forcedDark]] as const) {
        expect(b, `--${token} in ${label}`).toMatch(new RegExp(`--${token}:`))
      }
    }
  })

  test('Tailwind colour utilities exist for shadcn names and the source colours', () => {
    const theme = block(tw, '@theme inline')
    for (const name of Object.keys(MAP)) expect(theme).toContain(`--color-${name}: var(--${name});`)
    for (const src of ['coding', 'music', 'watch', 'read', 'workout', 'cal', 'photo', 'screen', 'doom', 'place', 'web', 'water']) {
      expect(theme).toContain(`--color-src-${src}: var(--c-${src});`)
    }
  })
})

describe('tokens.css', () => {
  // shadcn owns --input (a border colour), --accent (a hover background) and --muted (a muted background),
  // so the dashboard's own tokens of those names are renamed: --field, --brand(-text), --text-muted.
  test('no dashboard token shares a name with a shadcn variable', () => {
    const tokens = css('tokens.css')
    for (const name of Object.keys(MAP)) expect(tokens, `--${name}`).not.toMatch(new RegExp(`--${name}:`))
    for (const name of ['field', 'brand', 'brand-text', 'text-muted']) expect(tokens.match(new RegExp(`--${name}:`, 'g'))?.length, name).toBe(3)
  })

  test('no style or script still reads a renamed token', () => {
    const { execSync } = require('node:child_process') as typeof import('node:child_process')
    const hits = execSync(`grep -rnE -- "--(accent|accent-text|muted|input)\\b[^-]" app --include=*.vue --include=*.ts --include=*.css | grep -v assets/css/tailwind.css || true`, { cwd: resolve(__dirname, '../..') }).toString()
    expect(hits).toBe('')
  })
})

describe('base.css', () => {
  test('everything sits inside @layer legacy', () => {
    const base = css('base.css').replace(/\/\*[\s\S]*?\*\//g, '').trim()
    expect(base.startsWith('@layer legacy {')).toBe(true)
    expect(block(base, '@layer legacy').length).toBeGreaterThan(base.length - '@layer legacy {}'.length - 4)
  })
})

describe('room to breathe (spacing tokens)', () => {
  const tokens = css('tokens.css')
  const base = css('base.css')
  /** The declarations of the first rule whose selector list is exactly `selector`. */
  const rule = (selector: string) => base.match(new RegExp(`(?:^|[\\s}])${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? ''

  test('tokens.css defines the spacing tokens, tighter on phones', () => {
    const root = block(tokens, ':root')
    expect(root).toMatch(/--gap:\s*20px;/)
    expect(root).toMatch(/--pad:\s*20px;/)
    expect(root).toMatch(/--pad-tile:\s*16px 18px;/)
    expect(root).toMatch(/--row:\s*40px;/)
    const phone = block(tokens, '@media (max-width: 859.98px)')
    expect(phone).toMatch(/--gap:\s*12px;/)
    expect(phone).toMatch(/--pad:\s*16px;/)
  })

  test('the body font is 14px/1.5', () => {
    expect(rule('body')).toMatch(/font:\s*14px\/1\.5 /)
  })

  // Since Task 7 the card and tile rules live in the shadcn-based components (Card.vue, StatTile.vue).
  const component = (f: string) => readFileSync(resolve(__dirname, '../../app/components/ui', f), 'utf8')

  test('the grid, page column and cards use the tokens, not literal gaps', () => {
    expect(rule('.grid:not([data-slot])')).toContain('gap: var(--gap)')
    expect(rule('.wrap')).toContain('gap: var(--gap)')
    expect(component('Card.vue')).toContain('p-(--pad)')
    expect(component('StatTile.vue')).toContain('p-(--pad-tile)')
    expect(rule('.rows > *')).toContain('min-height: var(--row)')
    for (const s of ['.grid:not([data-slot])', '.wrap']) expect(rule(s), s).not.toMatch(/gap:\s*16px/)
  })

  test('cards get a 14px inner gap, larger headings and values, and a roomier page', () => {
    expect(component('Card.vue')).toMatch(/gap-3\.5/)
    expect(component('Card.vue')).toMatch(/text-\[14\.5px\]/)
    expect(component('StatTile.vue')).toMatch(/text-2xl/)
    expect(rule('.main')).toMatch(/padding:\s*28px 36px 56px/)
  })
})

describe('legacy element styles and shadcn parts', () => {
  // The old global element rules (button, input, table, …) must not restyle shadcn parts, which all carry data-slot.
  const ELEMENTS = ['section', 'h1', 'h2', 'input', 'select', 'button', 'label', 'table', 'th', 'td']
  test('every bare element selector in base.css skips [data-slot]', () => {
    const base = css('base.css').replace(/\/\*[\s\S]*?\*\//g, '')
    // split selector lists on top-level commas only (not the ones inside :where(…))
    const split = (list: string) => list.split(/,(?![^(]*\))/).map(x => x.trim())
    // since Task 9 they also sit under :where(.legacy); look at what follows that
    const selectors = [...base.matchAll(/(^|\n)\s*([^{}@\n][^{}]*)\{/g)].flatMap(m => split(m[2]!)).map(x => x.replace(/^:where\(\.legacy\)\s+/, ''))
    const bare = selectors.filter(s => ELEMENTS.some(e => new RegExp(`^${e}(?![-\\w])`).test(s)))
    expect(bare.length).toBeGreaterThan(5)
    for (const s of bare) expect(s, s).toMatch(/^\w+:where\(:not\(\[data-slot\]\)\)/)
  })
})
