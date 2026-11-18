import { getDb } from '../../db/client'
import { latestSnapshot } from '../../snapshots/store'

type Person = { id: string; name: string; birthDate: string | null; isHidden: boolean }

/** People Immich has named and not hidden, by name. */
export default defineEventHandler(async () => {
  const snap = await latestSnapshot<Person[]>(getDb(), 'immich', 'people')
  return (snap?.data ?? [])
    .filter(p => typeof p.name === 'string' && p.name.trim() !== '' && !p.isHidden)
    .map(p => ({ id: p.id, name: p.name }))
    .sort((a, b) => a.name.localeCompare(b.name))
})
