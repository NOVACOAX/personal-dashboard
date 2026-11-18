import type { H3Event } from 'h3'
import { createError, readBody } from 'h3'
import { getDb } from '../db/client'
import { getSourceConfig, mergeSourceConfig, setSourceConfig } from '../lib/sourceConfig'
import { SOURCE_CONFIGS } from './validate'

/**
 * PUT /api/sources/<jellyfin|immich|kavita|opengym>: check the connection, then save it.
 * A body of `{ "remove": true }` disconnects the source (its jobs then skip as not-configured).
 *
 * Shared because a source with its own route folder (e.g. `api/sources/jellyfin/`) hides the
 * `[provider].put.ts` route for that name; those folders call this from their own `index.put.ts`.
 */
export async function saveSourceConfig(event: H3Event, name: string) {
  if (!Object.hasOwn(SOURCE_CONFIGS, name)) throw createError({ statusCode: 404, statusMessage: `Unknown source: ${name}` })
  const spec = SOURCE_CONFIGS[name as keyof typeof SOURCE_CONFIGS]
  const body = await readBody(event)
  if (body?.remove === true) {
    // openGym needs no key (it's read from disk), so "disconnected" has to be remembered explicitly.
    await setSourceConfig(getDb(), name, name === 'opengym' ? { disabled: true } : null)
    return { ok: true, removed: true }
  }
  const parsed = spec.schema.safeParse(body)
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') })
  try {
    await spec.check(parsed.data as never, fetch)
  } catch (err) {
    throw createError({ statusCode: 400, statusMessage: `Could not connect to ${name}: ${err instanceof Error ? err.message : String(err)}` })
  }
  const existing = (await getSourceConfig<Record<string, unknown>>(getDb(), name)) ?? {}
  await setSourceConfig(getDb(), name, mergeSourceConfig(existing, parsed.data as Record<string, unknown>))
  return { ok: true }
}
