import { z } from 'zod'
import { RangeQuery } from '../places/range'
import type { ScreenDevice } from '../../shared/types/screentime'

/** `?from&to` and `device=all|mac|iphone|tv` (default all). */
export function parseScreenQuery(raw: unknown): { from: string; to: string; device: ScreenDevice } {
  const { from, to } = RangeQuery.parse(raw)
  const { device } = z.object({ device: z.enum(['all', 'mac', 'iphone', 'android', 'tv']).default('all') }).parse(raw)
  return { from, to, device }
}
