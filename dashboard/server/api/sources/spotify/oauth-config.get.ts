import { randomBytes } from 'node:crypto'
import { getDb } from '../../../db/client'
import { getSetting, setSetting } from '../../../settings/store'
import { SPOTIFY_REDIRECT_URI, SPOTIFY_SCOPES, type SpotifyClientConfig } from '../../../sources/spotify/auth'

export default defineEventHandler(async () => {
  const db = getDb()
  const client = await getSetting<SpotifyClientConfig>(db, 'spotify.client')
  if (!client) throw createError({ statusCode: 400, statusMessage: 'Save the Spotify client ID and secret first' })
  const state = randomBytes(16).toString('hex')
  await setSetting(db, 'spotify.oauthState', state)
  const url = new URL('https://accounts.spotify.com/authorize')
  url.search = new URLSearchParams({
    client_id: client.clientId,
    response_type: 'code',
    redirect_uri: SPOTIFY_REDIRECT_URI,
    scope: SPOTIFY_SCOPES,
    state,
  }).toString()
  return { authorizeUrl: url.href }
})
