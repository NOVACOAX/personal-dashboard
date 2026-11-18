/** API paths that work without a login or device token. Everything else under /api/ needs one. */
export function isPublicApiPath(path: string): boolean {
  return path === '/api/health' || path === '/api/auth/login' || path.startsWith('/api/_auth/')
}
