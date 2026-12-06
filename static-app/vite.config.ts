/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * GitHub Pages cannot send HTTP headers, so the Content-Security-Policy is a <meta> tag. The static edition makes no
 * network requests of its own: scripts, styles, fonts and data come only from the site itself.
 */
function contentSecurityPolicy(): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ')
  return {
    name: 'ldc-csp-meta',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
  }
}

/**
 * GitHub Pages has no rewrite rules: a path that is not a file (a deep link such as /ldc-practice-lab/exam/…, or a
 * refresh on one) is answered with 404.html. Making that file a copy of the app lets the router open the right page.
 */
function spaFallback(): Plugin {
  let outDir = 'dist'
  return {
    name: 'ldc-spa-fallback',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      copyFileSync(resolve(outDir, 'index.html'), resolve(outDir, '404.html'))
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    // A GitHub Pages project site is served under /<repository>/: the deploy workflow sets VITE_BASE to that path.
    base: process.env.VITE_BASE ?? env.VITE_BASE ?? '/',
    plugins: [react(), tailwindcss(), contentSecurityPolicy(), spaFallback()],
    server: { port: 5183, strictPort: true },
    preview: { port: 4183, strictPort: true },
    build: {
      outDir: 'dist',
      sourcemap: false,
      chunkSizeWarningLimit: 1500,
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
      setupFiles: ['./src/test/setup.ts'],
    },
  }
})
