import { getDb } from '../../db/client'
import { sourceLinks } from '../../lib/sourceLinks'

/** Addresses of Jellyfin, Immich and Kavita for "open in …" links. Never includes API keys. */
export default defineEventHandler(() => sourceLinks(getDb()))
