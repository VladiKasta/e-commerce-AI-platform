import { fileURLToPath } from "node:url"
// Test-only Nuxt layer. Not mounted by the production storefront.
export default defineNuxtConfig({
  extends: ["../../.."],
  buildDir: "/tmp/starter-public-sdk-nuxt",
  alias: {
    "~": fileURLToPath(new URL("../../../app", import.meta.url)),
    "@": fileURLToPath(new URL("../../../app", import.meta.url)),
    "#shared": fileURLToPath(new URL("../../../shared", import.meta.url)),
  },
  nitro: { handlers: [{ route: "/store/products", method: "get", handler: fileURLToPath(new URL("./server/routes/store/products.get.ts", import.meta.url)) }] },
  pages: false,
  css: [],
  devtools: { enabled: false },
  app: { rootId: "__nuxt" },
})
