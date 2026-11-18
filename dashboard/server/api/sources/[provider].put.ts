import { getDb } from '../../db/client'
import { getSourceConfig, setSourceConfig } from '../../lib/sourceConfig'
import { type ConfigurableSource, SOURCE_CONFIGS } from '../../sources/validate'

/**
 * PUT /api/sources/<jellyfin|immich|kavita|opengym>: check the connection, then save it.
 * A body of `{ "remove": true }` disconnects the source (its jobs then skip as not-configured).
 * WakaTime and Spotify keep their own routes from stage 1a (static routes win over this one).
 */
export default defineEventHandler(async (event) => {
  const name = getRouterParam(event, 'provider') as ConfigurableSource
  const spec = SOURCE_CONFIGS[name]
  if (!spec) throw createError({ statusCode: 404, statusMessage: `Unknown source: ${name}` })
  const body = await readBody(event)
  if (body?.remove === true) {
    await setSourceConfig(getDb(), name, null)
    return { ok: true, removed: true }
  }
  const parsed = spec.schema.safeParse(body)
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') })
  try {
    await spec.check(parsed.data as never, fetch)
  } catch (err) {
    throw createError({ statusCode: 400, statusMessage: `Could not connect to ${name}: ${err instanceof Error ? err.message : String(err)}` })
  }
  // Keep settings the form doesn't send (e.g. the chosen Jellyfin account when only the key changes).
  const existing = (await getSourceConfig<Record<string, unknown>>(getDb(), name)) ?? {}
  await setSourceConfig(getDb(), name, { ...existing, ...parsed.data })
  return { ok: true }
})
