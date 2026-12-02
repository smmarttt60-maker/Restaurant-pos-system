import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests are plain JavaScript functions, so no browser is needed.
// (Component tests, if we add them later, can opt in to a browser-like environment.)
export default defineConfig({
  plugins: [react()], // so the .jsx screens can be drawn in tests exactly as in the app
  resolve: { alias: { '@pos-shared': fileURLToPath(new URL('../pos-shared/src', import.meta.url)) } },
  test: {
    include: ['tests/**/*.test.js'],
    environment: 'node',
  },
});
