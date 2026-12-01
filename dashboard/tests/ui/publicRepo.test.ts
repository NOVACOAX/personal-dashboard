import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

// The repo is public: no personal name in committed code (stage 3 plan, global constraints).
const ROOTS = ['server', 'app', 'shared', '../deploy']
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n)
  if (n === 'node_modules' || n.startsWith('.')) return []
  return statSync(p).isDirectory() ? files(p) : /\.(ts|vue|sh|yml|md|sql)$/.test(n) ? [p] : []
})

test('no personal first name in server, app, shared or deploy', () => {
  const hits = ROOTS.flatMap(files).filter(f => /\bHugh\b/i.test(readFileSync(f, 'utf8')))
  expect(hits).toEqual([])
})
