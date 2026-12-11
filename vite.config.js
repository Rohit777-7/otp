import process from 'node:process'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const DEFAULT_SITE_NAME = 'Rational House'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const siteName = escapeHtml(env.VITE_SITE_NAME || DEFAULT_SITE_NAME)

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        // Puts the configured brand name into index.html (<title>, meta).
        name: 'site-name-in-html',
        transformIndexHtml: (html) => html.replaceAll('%SITE_NAME%', siteName),
      },
    ],
    build: {
      // Never inline fonts as data: URIs; the Content-Security-Policy in
      // vercel.json only allows fonts served from this origin.
      assetsInlineLimit: (filePath) => (/\.(woff2?|ttf|otf)$/.test(filePath) ? false : undefined),
    },
  }
})

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}
