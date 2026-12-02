import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// The rules shared with the backend live in the sibling folder pos-shared.
const sharedRules = fileURLToPath(new URL('../pos-shared/src', import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@pos-shared': sharedRules } },
  // let the dev server read files from the sibling pos-shared folder
  server: { fs: { allow: ['..'] } },
})
