import { getDb } from '../../db/client'
import { getSourceConfig } from '../../lib/sourceConfig'
import type { KavitaConfig } from '../../sources/kavita/client'
import { KavitaProxyError, proxyKavita } from '../../sources/kavita/proxy'

/**
 * Hearth's reader → Kavita: `/api/kavita/api/Book/12/book-page?page=3` is Kavita's `/api/Book/12/book-page?page=3`,
 * sent with the dashboard's own Kavita login. Only the reader's calls are allowed (`sources/kavita/proxy.ts`).
 */
export default defineEventHandler(async (event) => {
  const path = `/${getRouterParam(event, 'path') ?? ''}`
  const search = event.path.includes('?') ? event.path.slice(event.path.indexOf('?') + 1) : ''
  const method = event.method
  try {
    const answer = await proxyKavita(await getSourceConfig<KavitaConfig>(getDb(), 'kavita'), {
      method,
      path,
      query: search,
      body: method === 'POST' ? await readBody(event) : undefined,
      userAgent: getRequestHeader(event, 'user-agent'),
    }, fetch)
    setResponseStatus(event, answer.status)
    setResponseHeaders(event, answer.headers)
    return answer.body ?? ''
  } catch (e) {
    if (e instanceof KavitaProxyError) throw createError({ statusCode: e.statusCode, statusMessage: e.statusMessage })
    throw e
  }
})
