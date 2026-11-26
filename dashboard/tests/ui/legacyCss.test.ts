import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// A guard that grows as the pages move onto shadcn parts: the old hand-made classes leave base.css once the
// components that used them are rebuilt, and nothing in the app keeps using a class that no longer exists.
const app = resolve(__dirname, '../../app')
const base = readFileSync(join(app, 'assets/css/base.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** Does base.css have a rule whose selector mentions `.name` (not `.name-other`)? */
const defines = (name: string) => new RegExp(`\\.${name}(?![-\\w])[^{}]*\\{`).test(base)

function vueFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory()
    ? (e.name === 'shadcn' ? [] : vueFiles(join(dir, e.name)))
    : e.name.endsWith('.vue') ? [join(dir, e.name)] : [])
}
/** Files whose template uses `class="… name …"` (static class lists only). */
const usedIn = (name: string) => vueFiles(app).filter((f) => {
  const template = readFileSync(f, 'utf8').split('<style')[0]!
  return [...template.matchAll(/\sclass="([^"]*)"/g)].some(m => m[1]!.split(/\s+/).includes(name))
}).map(f => f.slice(app.length + 1))

describe('Task 7: cards, tiles, chips and empty states are shadcn parts', () => {
  const GONE = ['card', 'card-h', 'card-sub', 'tile', 'delta', 'empty', 'face', 'mini', 'card-err', 'card-wait']
  test.each(GONE)('base.css no longer defines .%s', (name) => { expect(defines(name)).toBe(false) })
  test.each(GONE)('no template still uses the global .%s', (name) => {
    // A component may keep a class of the same name only if it styles it itself (scoped).
    const users = usedIn(name).filter(f => !new RegExp(`<style[^>]*scoped[^>]*>[\\s\\S]*\\.${name}(?![-\\w])`).test(readFileSync(join(app, f), 'utf8')))
    expect(users).toEqual([])
  })
})

describe('Task 8: buttons, toggles, tabs, tables, the sheet and selects are shadcn parts', () => {
  // Login keeps the old look (Settings was rebuilt in polish 4c).
  const OLD_PAGES = /^pages\/login\.vue/
  const files = () => vueFiles(app).map(f => f.slice(app.length + 1)).filter(f => !OLD_PAGES.test(f))
  const template = (f: string) => readFileSync(join(app, f), 'utf8').split('<style')[0]!

  test.each(['btn', 'seg'])('no page or component outside Settings uses class "%s"', (name) => {
    const users = files().filter(f => [...template(f).matchAll(/\sclass="([^"]*)"/g)].some(m => m[1]!.split(/\s+/).includes(name)))
    expect(users).toEqual([])
  })
  test.each(['<select', '<table'])('no page or component outside Settings has a native %s', (tag) => {
    expect(files().filter(f => template(f).includes(tag))).toEqual([])
  })
  test.each(['btn', 'seg', 'sheet', 'sheet-back'])('base.css no longer defines .%s', (name) => { expect(defines(name)).toBe(false) })
})

describe('Task 9: the old element styles only reach Settings and login', () => {
  const ELEMENTS = ['section', 'h1', 'h2', 'input', 'select', 'button', 'label', 'table', 'th', 'td']
  const raw = readFileSync(join(app, 'assets/css/base.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  // every selector in a rule list, split on top-level commas
  const selectors = [...raw.matchAll(/(^|[\n{}])\s*([^{}@\n][^{}]*)\{/g)].flatMap(m => m[2]!.split(/,(?![^(]*\))/).map(x => x.trim()))
  // A rule that starts with a bare element (`button`, `h1:where(…)`, `:where(input[…])`) reaches every such element,
  // shadcn parts included; class-scoped ones (`.head h1`, `.tabbar button`) only reach the dashboard's own markup.
  const touches = (sel: string) => ELEMENTS.some(e => new RegExp(`^(:where\\()?${e}(?![-\\w])`).test(sel))

  test('every rule that starts with one of those elements is scoped under .legacy', () => {
    const offenders = selectors.filter(touches).filter(s => !/^\.legacy(?![-\w])/.test(s) && !/^:where\(\.legacy\)/.test(s))
    expect(offenders).toEqual([])
  })
  test('they all sit inside @layer legacy', () => {
    expect(raw.trim().startsWith('@layer legacy {')).toBe(true)
  })
  test('login and Events (the pre-1d pages left) put .legacy on their root', () => {
    for (const f of ['pages/login.vue', 'pages/events.vue']) {
      const tpl = readFileSync(join(app, f), 'utf8').split('<style')[0]!
      const root = tpl.slice(tpl.indexOf('<template>') + '<template>'.length).match(/<(\w[\w-]*)([^>]*)>/)!
      expect(root[2], f).toMatch(/class="[^"]*\blegacy\b/)
    }
  })
})

test("the alert dialog doesn't use the bare 'grid' class (base.css .grid is a 12-column page grid)", () => {
  const src = readFileSync(join(app, 'components/shadcn/alert-dialog/AlertDialogContent.vue'), 'utf8')
  expect(src.split(/[\s'"]+/)).not.toContain('grid')
})

describe('4c: Settings is rebuilt from shadcn parts', () => {
  const settingsFiles = () => vueFiles(app).map(f => f.slice(app.length + 1)).filter(f => f === 'pages/settings.vue' || f.startsWith('components/settings/'))
  const template = (f: string) => readFileSync(join(app, f), 'utf8').split('<style')[0]!
  test('no Settings file carries .legacy', () => {
    expect(settingsFiles().filter(f => /class="[^"]*\blegacy\b/.test(template(f)))).toEqual([])
  })
  test.each(['<input', '<button', '<select', '<table', '<textarea', '<details'])('no Settings file has a native %s', (tag) => {
    expect(settingsFiles().filter(f => new RegExp(`${tag}[\\s>]`).test(template(f)))).toEqual([])
  })
})

test('the page grid (.grid, 12 columns) never reaches a shadcn part that uses Tailwind\'s `grid` utility', () => {
  // Dialogs, the checkbox and the calendars carry class="grid …" and data-slot; twelve columns squash them.
  const rule = base.match(/(^|\n)\s*([^{}\n]*\.grid(?![-\w])[^{}]*)\{[^}]*grid-template-columns/)
  expect(rule?.[2]?.trim()).toBe('.grid:not([data-slot])')
})
