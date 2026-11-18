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
