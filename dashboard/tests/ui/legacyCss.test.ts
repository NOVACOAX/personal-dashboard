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
  // Settings and login keep the old look until phase 4 rebuilds Settings.
  const OLD_PAGES = /^(pages\/settings\.vue|pages\/login\.vue|components\/settings\/)/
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
