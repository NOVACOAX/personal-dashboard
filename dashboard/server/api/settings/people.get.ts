import { getDb } from '../../db/client'
import { peopleSettings } from '../../people/settings'

/** Settings › People: what goes to Contacts by default, the Contacts sync, and whether Immich takes names. */
export default defineEventHandler(() => peopleSettings(getDb()))
