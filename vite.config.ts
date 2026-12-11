import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  build: { rollupOptions: { input: { day: 'index.html', tray: 'tray.html' } } },
  plugins: [react(), {
    name: 'day-local-refresh-csp',
    transformIndexHtml(html, context) {
      // React refresh inserts a local inline preamble in development only.
      // Packaged HTML retains the stricter script-src 'self' policy.
      return context.server ? html.replace("script-src 'self';", "script-src 'self' 'unsafe-inline';") : html
    },
  }],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
})
