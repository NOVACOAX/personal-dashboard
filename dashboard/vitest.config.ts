import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    globals: true,
    testTimeout: 20000,
    // Same zone as the server container, so "read as local time" bugs show up in tests.
    env: { TZ: 'Africa/Nairobi' },
  },
})
