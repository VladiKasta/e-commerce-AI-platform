import { fileURLToPath } from 'node:url'
// Test-only layer: no routes/pages are added to the shipped storefront.
export default defineNuxtConfig({
  extends: ['../../..'],
  buildDir: '/tmp/starter-store-form-nuxt',
  alias: {
    '~': fileURLToPath(new URL('../../../app', import.meta.url)),
    '@': fileURLToPath(new URL('../../../app', import.meta.url)),
    '#shared': fileURLToPath(new URL('../../../shared', import.meta.url)),
  },
  pages: false,
  devtools: { enabled: false },
})
