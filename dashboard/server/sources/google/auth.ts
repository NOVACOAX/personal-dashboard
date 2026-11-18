import { oauthProvider } from '../../lib/oauth'

/** Calendar only for now; Contacts (stage 3) will add a scope and ask for consent once more. */
export const google = oauthProvider({
  name: 'google',
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  scopes: 'https://www.googleapis.com/auth/calendar.readonly',
  clientAuth: 'body',
  // offline + consent: Google only returns a refresh token when asked like this.
  extraAuthorizeParams: { access_type: 'offline', prompt: 'consent' },
})
