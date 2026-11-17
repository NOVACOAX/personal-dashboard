import { createHash, timingSafeEqual } from 'node:crypto'

const digest = (s: string) => createHash('sha256').update(s).digest()

/** Constant-time compare of the submitted password with the configured one. */
export function passwordMatches(configured: string | undefined, submitted: string): boolean {
  if (!configured) return false
  return timingSafeEqual(digest(configured), digest(submitted))
}
