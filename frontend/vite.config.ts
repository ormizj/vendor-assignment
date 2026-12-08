import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // The SPA calls /api on its own origin, and the dev server forwards it to Laravel, so there is no
    // API base URL and no CORS (ASSESSMENTS.md D-30). 127.0.0.1 is where `php artisan serve` listens.
    // The end-to-end suite points it at its own API with API_PROXY_TARGET (D-51). That variable is read
    // here, by Node, and never reaches the browser bundle.
    proxy: {
      '/api': process.env.API_PROXY_TARGET || 'http://127.0.0.1:8000',
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    restoreMocks: true,
  },
})
