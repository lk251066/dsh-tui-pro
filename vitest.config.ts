import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    // Keep file-backed persistence tests from racing dozens of Node workers
    // for the same disk on high-core machines. Retain the test timeouts.
    minWorkers: 1,
    maxWorkers: 4,
    environment: 'node',
    include: ['packages/*/tests/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['packages/*/src/**/*.ts'],
      exclude: ['packages/*/tests/**'],
    },
  },
})
