import type { Db } from '../../db/client'
import { setSetting } from '../../settings/store'
import { YoutubeApiError, listVideos } from './lengths'

/** A public video every key can see, to check a key before saving it. */
const KNOWN_ID = 'dQw4w9WgXcQ'

export class YoutubeKeyError extends Error {}

/** Checks the key with one `videos.list` call, then stores it (null removes it). */
export async function saveYoutubeKey(db: Db, apiKey: string | null, fetchFn: typeof fetch): Promise<void> {
  if (apiKey === null) {
    await setSetting(db, 'youtube.apiKey', null)
    return
  }
  try {
    await listVideos(apiKey, [KNOWN_ID], fetchFn)
  } catch (err) {
    if (err instanceof YoutubeApiError && (err.status === 400 || err.status === 403)) throw new YoutubeKeyError('YouTube rejected this key')
    throw new YoutubeKeyError(`Could not reach YouTube (${err instanceof Error ? err.message : String(err)})`)
  }
  await setSetting(db, 'youtube.apiKey', apiKey)
}
