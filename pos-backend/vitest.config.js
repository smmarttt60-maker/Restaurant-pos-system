import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    globalSetup: ['tests/setup/globalSetup.js'],
    // The FIRST run downloads a MongoDB test server, which can take a few minutes.
    hookTimeout: 600_000,
    testTimeout: 30_000,
  },
});
