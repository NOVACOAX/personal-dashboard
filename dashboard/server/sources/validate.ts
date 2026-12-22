import { z } from 'zod'
import { checkChirp } from './chirp/client'
import { immichClient } from './immich/client'
import { jellyfinClient } from './jellyfin/client'
import { kavitaClient } from './kavita/client'
import { listStateFiles } from './opengym/read'

const url = z.string().trim().url().transform(s => s.replace(/\/$/, ''))
const key = z.string().trim().min(8)

/**
 * Connection settings per pull source, and a live check that runs before saving.
 */
export const SOURCE_CONFIGS = {
  jellyfin: {
    schema: z.object({ baseUrl: url, apiKey: key, userId: z.string().trim().optional() }),
    check: async (c: { baseUrl: string; apiKey: string }, fetchFn: typeof fetch) => { await jellyfinClient(c, fetchFn).info() },
  },
  immich: {
    schema: z.object({ baseUrl: url, apiKey: key }),
    check: async (c: { baseUrl: string; apiKey: string }, fetchFn: typeof fetch) => { await immichClient(c, fetchFn).me() },
  },
  kavita: {
    schema: z.object({ baseUrl: url, apiKey: key }),
    check: async (c: { baseUrl: string; apiKey: string }, fetchFn: typeof fetch) => { await kavitaClient(c, fetchFn).login() },
  },
  opengym: {
    // `webUrl`: where openGym's own web app is, for Workouts' "Open openGym" link.
    schema: z.object({ file: z.string().regex(/^state-[\w-]+\.json$/), webUrl: url.refine(u => /^https?:\/\//i.test(u), 'http(s) only').optional() })
      .transform(c => ({ ...c, disabled: false })),
    check: async (c: { file: string }) => {
      if (!(await listStateFiles()).includes(c.file)) throw new Error(`no openGym profile file named ${c.file}`)
    },
  },
  chirp: {
    // `cjk_<id>.<auth secret>.<unlock secret>`, made on the Chirp server's web page.
    schema: z.object({ baseUrl: url, apiKey: z.string().trim().regex(/^cjk_[^.\s]+\.[^.\s]+\.[^.\s]+$/, 'not a Chirp API key (cjk_…)') }),
    check: (c: { baseUrl: string; apiKey: string }, fetchFn: typeof fetch) => checkChirp(c, fetchFn),
  },
} satisfies Record<string, { schema: z.ZodType; check: (c: never, f: typeof fetch) => Promise<void> }>

export type ConfigurableSource = keyof typeof SOURCE_CONFIGS
