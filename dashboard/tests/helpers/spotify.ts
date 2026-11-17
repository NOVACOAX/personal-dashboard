import type { Db } from '../../server/db/client'
import { setSetting } from '../../server/settings/store'

export async function connectSpotify(db: Db) {
  await setSetting(db, 'spotify.client', { clientId: 'cid', clientSecret: 'secret' })
  await setSetting(db, 'spotify.token', { refreshToken: 'r', accessToken: 'tok', expiresAt: Date.parse('2100-01-01'), scope: '' })
  await setSetting(db, 'spotify.status', 'connected')
}
