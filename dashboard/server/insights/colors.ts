import type { Db } from '../db/client'
import { getSetting, setSetting } from '../settings/store'

export type SlotEntity = { key: string; minutes90d: number }
export type ColorKind = 'projects' | 'languages'

/**
 * Stable chart colours: each entity keeps its slot (0..slots-1) for as long as it holds one, whatever its
 * rank today. A newcomer takes the lowest free slot; with none free it takes the slot of the holder with
 * the least time in the last 90 days, if it has more (a holder not in `entities` counts as 0 minutes).
 * Newcomers are handled in the order given, so pass the busiest first.
 */
export function assignSlots(current: Record<string, number>, entities: SlotEntity[], slots = 8): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [k, s] of Object.entries(current)) if (Number.isInteger(s) && s >= 0 && s < slots) out[k] = s
  const minutes = new Map(entities.map(e => [e.key, e.minutes90d]))
  for (const ent of entities) {
    if (ent.key in out) continue
    const taken = new Set(Object.values(out))
    let free = -1
    for (let s = 0; s < slots; s++) if (!taken.has(s)) { free = s; break }
    if (free >= 0) { out[ent.key] = free; continue }
    let weakest: string | null = null
    let least = Infinity
    for (const k of Object.keys(out)) {
      const m = minutes.get(k) ?? 0
      if (m < least) { least = m; weakest = k }
    }
    if (weakest !== null && ent.minutes90d > least) {
      out[ent.key] = out[weakest]!
      delete out[weakest]
    }
  }
  return out
}

/** Assigns and saves slots under `ui.colors.<kind>`; returns each requested key's slot, or null for "Other". */
export async function colorsFor(db: Db, kind: ColorKind, entities: SlotEntity[]): Promise<Record<string, number | null>> {
  const key = `ui.colors.${kind}`
  const current = (await getSetting<Record<string, number>>(db, key)) ?? {}
  const next = assignSlots(current, entities)
  if (JSON.stringify(next) !== JSON.stringify(current)) await setSetting(db, key, next)
  return Object.fromEntries(entities.map(e => [e.key, next[e.key] ?? null]))
}
