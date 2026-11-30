/** API paths that work without a login or device token. Everything else under /api/ needs one. */
export function isPublicApiPath(path: string): boolean {
  return path === '/api/health' || path === '/api/auth/login' || path.startsWith('/api/_auth/')
    // A reminder button: its signed, one-time URL is its auth (server/reminders/actions.ts).
    || path === '/api/reminders/act'
}

/**
 * Paths that need a login or device token: everything under /api/ except the public ones, and the self-hosted
 * map files under /maps/. Case-insensitive, so no spelling of the prefix skips the check.
 */
export function requiresAuth(path: string): boolean {
  const lower = path.toLowerCase()
  return lower.startsWith('/maps/') || (lower.startsWith('/api/') && !isPublicApiPath(path))
}
