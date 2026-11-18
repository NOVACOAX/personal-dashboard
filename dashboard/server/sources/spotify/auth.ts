import type { Db } from '../../db/client'
import {
  type OAuthClientConfig, type OAuthStatus, type OAuthToken, REDIRECT_URI, ReconnectNeeded, oauthProvider,
} from '../../lib/oauth'

export const SPOTIFY_SCOPES = 'user-read-currently-playing user-read-playback-state user-read-recently-played user-top-read user-library-read playlist-read-private playlist-read-collaborative user-follow-read user-read-private'
export const SPOTIFY_REDIRECT_URI = REDIRECT_URI

export type SpotifyClientConfig = OAuthClientConfig
export type SpotifyToken = OAuthToken
export type SpotifyStatus = OAuthStatus
export { ReconnectNeeded as SpotifyReconnectNeeded }

export const spotify = oauthProvider({
  name: 'spotify',
  authorizeUrl: 'https://accounts.spotify.com/authorize',
  tokenUrl: 'https://accounts.spotify.com/api/token',
  scopes: SPOTIFY_SCOPES,
  clientAuth: 'basic',
})

export const exchangeCode = (db: Db, code: string, redirectUri: string, fetchFn: typeof fetch, now?: () => Date) =>
  spotify.exchangeCode(db, code, redirectUri, fetchFn, now)
export const getAccessToken = (db: Db, fetchFn: typeof fetch, now: () => Date) => spotify.getAccessToken(db, fetchFn, now)
