import { fileURLToPath } from 'node:url'
// Real storefront layer with a loopback fake upstream (commerce writes in memory only). No DB credentials.
export default defineNuxtConfig({
  extends: ['../../..'],
  buildDir: '/tmp/starter-ui-foundation-nuxt',
  devtools: { enabled: false },
  alias: {
    '~': fileURLToPath(new URL('../../../app', import.meta.url)),
    '@': fileURLToPath(new URL('../../../app', import.meta.url)),
    '#shared': fileURLToPath(new URL('../../../shared', import.meta.url)),
  },
  runtimeConfig: {
    medusaUrl: 'http://127.0.0.1:19096',
    sessionPassword: 'isolated-fixture-session-password-at-least32chars',
    contentSource: 'medusa',
    urlRedirectsEnabled: false,
    public: {
      medusaUrl: 'http://127.0.0.1:19306',
      medusaPublishableKey: 'pk_ui_foundation_fixture',
      siteUrl: 'http://127.0.0.1:19306',
      storeName: 'Foundation Store',
    },
  },
})
