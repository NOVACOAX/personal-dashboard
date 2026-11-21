import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // The app imports shared code as ~~/shared/… (a relative path out of app/ breaks Nitro's bundle).
  resolve: { alias: { '~~': fileURLToPath(new URL('.', import.meta.url)) } },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    globals: true,
    testTimeout: 20000,
    // Same zone as the server container, so "read as local time" bugs show up in tests.
    env: { TZ: 'Africa/Nairobi' },
  },
})
