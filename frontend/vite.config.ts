/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

// The API runs on :5278 in development; Vite proxies /api so cookies stay same-origin (SameSite=Strict).
const apiTarget = process.env.LDC_API_URL ?? 'http://localhost:5278'

/**
 * Static hosting (GitHub Pages) cannot send HTTP headers, so a build that talks to an API on another origin gets its
 * Content-Security-Policy as a <meta> tag: scripts only from the app's own origin, network access only to itself
 * and the API. (A same-origin build is protected by the header the API sends.)
 */
function contentSecurityPolicy(apiBase: string): Plugin {
  const apiOrigin = apiBase ? new URL(apiBase).origin : ''
  return {
    name: 'ldc-csp-meta',
    apply: 'build',
    transformIndexHtml() {
      if (!apiOrigin) return []
      const policy = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data: blob:",
        `connect-src 'self' ${apiOrigin}`,
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ')
      return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }]
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    // GitHub Pages serves a project site under /<repository>/; the deploy workflow sets VITE_BASE to that path.
    base: process.env.VITE_BASE ?? env.VITE_BASE ?? '/',
    plugins: [react(), tailwindcss(), contentSecurityPolicy((process.env.VITE_API_BASE_URL ?? env.VITE_API_BASE_URL ?? '').trim())],
    server: {
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target: apiTarget, changeOrigin: false } },
    },
    preview: {
      port: 4173,
      proxy: { '/api': { target: apiTarget, changeOrigin: false } },
    },
    build: {
      outDir: 'dist',
      sourcemap: true,
      chunkSizeWarningLimit: 1500,
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
      setupFiles: ['./src/test/setup.ts'],
    },
  }
})
