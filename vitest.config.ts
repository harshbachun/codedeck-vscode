import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/server/**/*.test.ts', 'tests/runner/**/*.test.ts'],
    testTimeout: 15000,
    hookTimeout: 15000,
  },
});
