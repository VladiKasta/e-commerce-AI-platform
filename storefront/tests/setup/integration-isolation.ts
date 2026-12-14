import { readFileSync } from "node:fs"
import { beforeAll, expect } from "vitest"
import { createRequire } from "node:module"
import { resetTestRateLimits, type TestRateLimitRedis } from "./reset-rate-limits"

// Runs before a test file is evaluated, including its top-level requests/hooks.
// Unit tests remain runnable without Docker or credentials.
export function assertIntegrationIsolation(): void {
  const refuse = () => { throw new Error("Integration tests require a fresh isolated demo store. Use make test or infrastructure/scripts/test-isolated.sh <test files>. Working-store execution is forbidden.") }
  const project = process.env.INTEGRATION_TEST_PROJECT
  if (!project || !/^ecommerce-integration-\d{14}-\d+$/.test(project) || process.env.NODE_ENV !== "test" || process.env.SDK_TEST_ENV !== "isolated") refuse()
  if (process.env.NUXT_MEDUSA_URL !== "http://medusa:9000" || process.env.NUXT_PUBLIC_MEDUSA_URL !== "http://medusa:9000" || process.env.MEILISEARCH_HOST !== "http://meilisearch:7700" || process.env.MAILPIT_HOST !== "http://mailpit:8025" || process.env.TEST_STOREFRONT_URL !== "http://localhost:3000" || process.env.NUXT_PUBLIC_SITE_URL !== "http://localhost:3000") refuse()
  if (process.env.REDIS_URL !== "redis://redis:6379" || process.env.ADMIN_EMAIL !== `admin-${project}@example.test` || !process.env.ADMIN_PASSWORD || !process.env.MEILISEARCH_MASTER_KEY) refuse()
  try {
    if (readFileSync("/server/test-config/.integration-project", "utf8").trim() !== project) refuse()
    const env = readFileSync("/server/test-config/.env", "utf8")
    const key = env.match(/^MEDUSA_PUBLISHABLE_KEY=(.*)$/m)?.[1]?.trim()
    if (!key || key !== process.env.NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY) refuse()
  } catch { refuse() }
}

if (expect.getState().testPath?.replaceAll("\\", "/").includes("/tests/integration/")) {
  assertIntegrationIsolation()
  beforeAll(async () => {
    assertIntegrationIsolation()
    const backendRequire = createRequire("/server/repo/backend/package.json")
    const cacheRequire = createRequire(backendRequire.resolve("@medusajs/medusa/cache-redis"))
    const Redis = cacheRequire("ioredis") as new (url: string, options: { maxRetriesPerRequest: number }) => TestRateLimitRedis
    await resetTestRateLimits(new Redis("redis://redis:6379", { maxRetriesPerRequest: 1 }))
  })
}
