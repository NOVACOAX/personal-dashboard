import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const api = join(__dirname, '../../server/api')

// Nitro lets a folder `x/` shadow `x.get.ts` and friends next to it (it 404'd for Jellyfin in production), so the
// habits and plants routes keep each handler either in a folder's index file or in a file with no folder twin.
test('habit routes resolve (no folder shadowing)', () => {
  for (const base of ['habits', 'plants', 'reminders']) {
    const walk = (dir: string) => {
      const entries = readdirSync(dir)
      for (const e of entries) {
        const full = join(dir, e)
        if (!statSync(full).isDirectory()) continue
        const shadowed = entries.filter(f => f.startsWith(`${e}.`) && f.endsWith('.ts'))
        expect(shadowed, `${full} shadows ${shadowed.join(', ')}`).toEqual([])
        walk(full)
      }
    }
    walk(join(api, base))
  }
  for (const f of ['habits/today.get.ts', 'habits/index.get.ts', 'habits/index.post.ts', 'habits/[id]/index.patch.ts', 'habits/[id]/index.delete.ts',
    'habits/[id]/history.get.ts', 'habits/[id]/goal.put.ts', 'habits/logs/index.post.ts', 'habits/logs/undo.post.ts',
    'plants/index.get.ts', 'plants/index.post.ts', 'plants/[id].patch.ts', 'plants/[id].delete.ts']) expect(existsSync(join(api, f)), f).toBe(true)
})
