import { oauthProvider } from '../../lib/oauth'

/** Calendar (read) and Contacts (read and write, stage 3 people): adding a scope means consenting once more. */
export const google = oauthProvider({
  name: 'google',
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  scopes: 'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/contacts',
  clientAuth: 'body',
  // offline + consent: Google only returns a refresh token when asked like this.
  extraAuthorizeParams: { access_type: 'offline', prompt: 'consent' },
})
