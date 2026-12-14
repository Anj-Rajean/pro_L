/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

const apiTarget = process.env.VITE_API_PROXY ?? 'http://127.0.0.1:8000'

/**
 * Référencement. L'adresse publique (VITE_SITE_URL, sans barre finale) n'est pas encore choisie :
 * tant qu'elle manque, ni plan du site ni adresse d'image de partage ne sont produits.
 */
function seo(site: string | undefined): Plugin {
  const pages = ['/', '/simulation', '/contact']
  return {
    name: 'iolty-seo',
    transformIndexHtml: () =>
      site
        ? [
            { tag: 'meta', attrs: { property: 'og:image', content: `${site}/images/partage.jpg` } },
            { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
            { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
          ]
        : [],
    generateBundle() {
      const privatePaths = ['/api/', '/admin', '/compte', '/espace'].map((path) => `Disallow: ${path}`)
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: [
          'User-agent: *',
          ...privatePaths,
          ...(site ? ['', `Sitemap: ${site}/sitemap.xml`] : []),
          '',
        ].join('\n'),
      })
      if (!site) return
      const urls = pages.map((path) => `  <url><loc>${site}${path}</loc></url>`).join('\n')
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), seo(loadEnv(mode, import.meta.dirname, 'VITE_').VITE_SITE_URL)],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    strictPort: true,
    // Même origine en développement : le cookie de renouvellement reste SameSite=Strict.
    proxy: { '/api': { target: apiTarget, changeOrigin: false } },
    // Les tests lisent les conditions réellement installées par le serveur (texte public).
    fs: { allow: ['.', '../backend/app/legal/content'] },
  },
  preview: {
    port: 4173,
    strictPort: true,
    proxy: { '/api': { target: apiTarget, changeOrigin: false } },
  },
  build: {
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/ },
            { name: 'query', test: /node_modules[\\/]@tanstack[\\/]/ },
            {
              name: 'forms',
              test: /node_modules[\\/](zod|react-hook-form|@hookform|libphonenumber-js)[\\/]/,
            },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    maxWorkers: 2,
    globals: false,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/test/**', 'src/**/*.test.{ts,tsx}', 'src/main.tsx', 'src/vite-env.d.ts'],
      reporter: ['text', 'html', 'lcov'],
      // Seuils exigés : 80 % global, 90 % pour les composants critiques (auth, sécurité, client HTTP).
      thresholds: {
        statements: 80,
        lines: 80,
        functions: 80,
        branches: 75,
        'src/features/auth/**': { statements: 90, lines: 90 },
        'src/components/ui/**': { statements: 90, lines: 90 },
        'src/lib/**': { statements: 90, lines: 90 },
        'src/routes/guards.tsx': { statements: 90, lines: 90 },
      },
    },
  },
}))
