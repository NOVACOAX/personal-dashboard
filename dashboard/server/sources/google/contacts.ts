import type { Db } from '../../db/client'
import { type OAuthToken } from '../../lib/oauth'
import { HttpError } from '../../lib/http'
import { getSetting } from '../../settings/store'

const BASE = 'https://people.googleapis.com/v1'
export const CONTACTS_SCOPE = 'https://www.googleapis.com/auth/contacts'

/** The contact fields the dashboard keeps (spec §6.1). */
export const PERSON_FIELDS = 'names,nicknames,phoneNumbers,emailAddresses,addresses,birthdays,biographies,photos,relations,organizations,genders,metadata'

type Typed = { type?: string; formattedType?: string; metadata?: { primary?: boolean } }
export type GDate = { year?: number; month?: number; day?: number }
/** A Google contact as the People API sends it, limited to PERSON_FIELDS. */
export type GContact = {
  resourceName: string
  etag: string
  metadata?: { deleted?: boolean; sources?: unknown[] }
  names?: ({ displayName?: string; givenName?: string; familyName?: string; unstructuredName?: string } & Typed)[]
  nicknames?: ({ value: string } & Typed)[]
  phoneNumbers?: ({ value: string; canonicalForm?: string } & Typed)[]
  emailAddresses?: ({ value: string } & Typed)[]
  addresses?: ({ formattedValue?: string; city?: string; country?: string; streetAddress?: string } & Typed)[]
  birthdays?: ({ date?: GDate; text?: string } & Typed)[]
  biographies?: ({ value: string; contentType?: string } & Typed)[]
  photos?: ({ url: string; default?: boolean } & Typed)[]
  relations?: ({ person: string } & Typed)[]
  organizations?: ({ name?: string; title?: string } & Typed)[]
  genders?: ({ value?: string } & Typed)[]
}

/** Google's answer that the stored sync token can't be used any more (7 days unused): list everything again. */
export class SyncTokenExpired extends Error {
  constructor() { super('contacts: sync token expired') }
}

/** A failed People API call. `reasons`: Google's error status and detail reasons (e.g. FAILED_PRECONDITION). */
export class GoogleApiError extends HttpError {
  constructor(status: number, reason: string, public reasons: string[]) { super(status, reason) }
}

async function failure(res: Response): Promise<Error> {
  const text = await res.text().catch(() => '')
  let message = text.trim().slice(0, 200)
  const reasons: string[] = []
  try {
    const err = (JSON.parse(text) as { error?: { message?: string; status?: string; details?: { reason?: string }[] } }).error
    if (err?.message) message = err.message
    if (err?.status) reasons.push(err.status)
    for (const d of err?.details ?? []) if (d.reason) reasons.push(d.reason)
  } catch { /* not JSON */ }
  if (res.status === 410 || reasons.includes('EXPIRED_SYNC_TOKEN')) return new SyncTokenExpired()
  return new GoogleApiError(res.status, message, reasons)
}

export function contactsClient(token: string, fetchFn: typeof fetch) {
  async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
    const res = await fetchFn(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) throw await failure(res)
    return await res.json() as T
  }
  const path = (resourceName: string) => `${BASE}/${resourceName.split('/').map(encodeURIComponent).join('/')}`

  return {
    /**
     * Every contact (no `syncToken`) or only what changed since it. Deleted contacts come back with
     * `metadata.deleted` when a token is given. Throws SyncTokenExpired when Google won't take the token.
     */
    async list(syncToken?: string): Promise<{ contacts: GContact[]; nextSyncToken: string }> {
      const contacts: GContact[] = []
      let pageToken = ''
      for (;;) {
        const q = new URLSearchParams({ personFields: PERSON_FIELDS, pageSize: '1000', requestSyncToken: 'true' })
        if (syncToken) q.set('syncToken', syncToken)
        if (pageToken) q.set('pageToken', pageToken)
        const res = await call<{ connections?: GContact[]; nextPageToken?: string; nextSyncToken?: string }>(`${BASE}/people/me/connections?${q}`)
        contacts.push(...res.connections ?? [])
        if (!res.nextPageToken) return { contacts, nextSyncToken: res.nextSyncToken ?? '' }
        pageToken = res.nextPageToken
      }
    },
    get: (resourceName: string) => call<GContact>(`${path(resourceName)}?personFields=${PERSON_FIELDS}`),
    /** Writes only `updatePersonFields`; `body.etag` must be the stored one, or Google refuses (400 FAILED_PRECONDITION). */
    update: (resourceName: string, body: Partial<GContact> & { etag: string }, updatePersonFields: string) =>
      call<GContact>(`${path(resourceName)}:updateContact?updatePersonFields=${updatePersonFields}&personFields=${PERSON_FIELDS}`, {
        method: 'PATCH', body: JSON.stringify({ resourceName, ...body }),
      }),
    async updatePhoto(resourceName: string, jpegBase64: string): Promise<GContact> {
      const res = await call<{ person: GContact }>(`${path(resourceName)}:updateContactPhoto`, {
        method: 'PATCH', body: JSON.stringify({ photoBytes: jpegBase64, personFields: PERSON_FIELDS }),
      })
      return res.person
    },
  }
}

export type ContactsClient = ReturnType<typeof contactsClient>

/** Whether the stored Google sign-in includes read-write Contacts (not only the calendar, nor contacts.readonly). */
export async function hasContactsScope(db: Db): Promise<boolean> {
  const token = await getSetting<OAuthToken>(db, 'google.token')
  return (token?.scope ?? '').split(/\s+/).includes(CONTACTS_SCOPE)
}

/** The name a contact goes by: its first display name, else its first email, else its first phone. */
export function contactDisplayName(c: GContact): string {
  return c.names?.find(n => n.displayName?.trim())?.displayName?.trim()
    ?? c.emailAddresses?.find(e => e.value?.trim())?.value.trim()
    ?? c.phoneNumbers?.find(p => p.value?.trim())?.value.trim()
    ?? ''
}
