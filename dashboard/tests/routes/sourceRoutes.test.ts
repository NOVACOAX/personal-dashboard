import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { SOURCE_CONFIGS } from '../../server/sources/validate'

const dir = join(__dirname, '../../server/api/sources')

// A folder `api/sources/<name>/` shadows `[provider].put.ts` for that name (it 404'd for Jellyfin
// and openGym in production), so such a folder must carry its own `index.put.ts`.
test('every configurable source that has its own route folder also has its own save route', () => {
  const folders = readdirSync(dir).filter(f => statSync(join(dir, f)).isDirectory() && !f.startsWith('['))
  for (const name of Object.keys(SOURCE_CONFIGS)) {
    if (folders.includes(name)) expect(existsSync(join(dir, name, 'index.put.ts')), `${name}/index.put.ts`).toBe(true)
  }
})

// The same holds for Disconnect: a folder or a static `<name>.put.ts` hides `[provider].delete.ts` for that name.
test('every source with its own route folder or file also has its own Disconnect route', () => {
  const entries = readdirSync(dir)
  const statics = new Set(entries.filter(f => !f.startsWith('[')).map(f => f.replace(/\.(put|delete|get|post)\.ts$/, '')))
  for (const name of ['jellyfin', 'immich', 'kavita', 'opengym', 'wakatime', 'youtube', 'spotify', 'google']) {
    if (!statics.has(name)) continue
    const own = existsSync(join(dir, name, 'index.delete.ts')) || existsSync(join(dir, `${name}.delete.ts`))
    expect(own, `${name} Disconnect route`).toBe(true)
  }
  expect(existsSync(join(dir, 'opengym', 'index.delete.ts'))).toBe(true)
})
