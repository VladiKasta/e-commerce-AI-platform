import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"
import { BaseSequencer, type TestSpecification } from "vitest/node"

const nuxtRequire = createRequire(createRequire(import.meta.url).resolve("nuxt/package.json"))
const nitroRequire = createRequire(nuxtRequire.resolve("nitropack/package.json"))

// Vitest 5 uses sequence.sequencer; sortTestsFiles is not a supported option.
class IntegrationSequencer extends BaseSequencer {
  async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const priority = (file: string): number => {
      if (file.includes("catalog-search") || file.includes("search-reconcile")) return 0
      if (file.includes("store-auth-notifications")) return 1
      // Upload scenarios consume the form IP budget; run after long commerce flows
      // and before explicit rate-limit exhaustion, without changing production limits.
      if (file.includes("/integration/form-files.spec.ts") || file.includes("/integration/cms-storefront.spec.ts")) return 2.5
      if (file.includes("store-auth-ratelimit") || file.includes("-rate-limit")) return 3
      return 2
    }
    return [...files].sort((a, b) => priority(a.moduleId) - priority(b.moduleId) || a.moduleId.localeCompare(b.moduleId))
  }
}

export default defineConfig({
  resolve: {
    alias: {
      // Unit tests resolve the same transitive H3 1.x as the installed Nitro.
      h3: nitroRequire.resolve("h3"),
      "#app": fileURLToPath(new URL("./node_modules/nuxt/dist/app/index.js", import.meta.url)),
      // Те же алиасы, что использует Nuxt 4 (srcDir = app/, shared-каталог).
      "~": fileURLToPath(new URL("./app", import.meta.url)),
      "@": fileURLToPath(new URL("./app", import.meta.url)),
      "#shared": fileURLToPath(new URL("./shared", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    setupFiles: ["./tests/setup/integration-isolation.ts"],
    include: ["tests/**/*.spec.ts"],
    // Интеграционные тесты делят один живой индекс Meilisearch: сценарий
    // сверки намеренно повреждает и ремонтирует его — параллельные файлы
    // видели бы временные повреждения. Файлы выполняются последовательно.
    fileParallelism: false,
    sequence: {
      // Exact demo assertions run before mutating files. Notification checks
      // precede other auth consumers; rate-limit exhaustion runs last.
      // All other files have a stable lexical order, independent of Vitest cache.
      sequencer: IntegrationSequencer,
    },
  },
})
