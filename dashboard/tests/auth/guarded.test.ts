import { requiresAuth } from '../../server/auth/public'

test('API paths and the self-hosted map files need a login, in any letter case', () => {
  for (const p of ['/api/events', '/API/events', '/maps/kenya.pmtiles', '/Maps/assets/fonts/x/0-255.pbf', '/MAPS/world.pmtiles']) expect(requiresAuth(p), p).toBe(true)
})

test('public paths and pages do not', () => {
  for (const p of ['/api/health', '/api/auth/login', '/api/_auth/session', '/', '/login', '/mapsfoo', '/_nuxt/x.js']) expect(requiresAuth(p), p).toBe(false)
})
