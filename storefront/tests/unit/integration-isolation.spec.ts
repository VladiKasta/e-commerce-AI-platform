import { afterEach, describe, expect, it, vi } from "vitest"
import { assertIntegrationIsolation } from "../setup/integration-isolation"
vi.hoisted(() => vi.resetModules())
const files = vi.hoisted(() => ({ marker: "ecommerce-integration-20261202150000-123", key: "pk_test_fixture" }))
vi.mock("node:fs", () => ({ readFileSync: (path: string) => {
  if (path.endsWith(".integration-project")) return files.marker
  return `MEDUSA_PUBLISHABLE_KEY=${files.key}\n`
} }))
function isolated() {
  for (const [key, value] of Object.entries({ REDIS_URL: "redis://redis:6379", ADMIN_EMAIL: "admin-ecommerce-integration-20261202150000-123@example.test", ADMIN_PASSWORD: "temporary-test-password", MEILISEARCH_MASTER_KEY: "temporary-test-key", INTEGRATION_TEST_PROJECT: "ecommerce-integration-20261202150000-123", NODE_ENV: "test", SDK_TEST_ENV: "isolated", NUXT_MEDUSA_URL: "http://medusa:9000", NUXT_PUBLIC_MEDUSA_URL: "http://medusa:9000", MEILISEARCH_HOST: "http://meilisearch:7700", MAILPIT_HOST: "http://mailpit:8025", TEST_STOREFRONT_URL: "http://localhost:3000", NUXT_PUBLIC_SITE_URL: "http://localhost:3000", NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: "pk_test_fixture" })) vi.stubEnv(key, value)
  files.marker = "ecommerce-integration-20261202150000-123"
  files.key = "pk_test_fixture"
}
afterEach(() => vi.unstubAllEnvs())
describe("Integration isolation fail-closed guard", () => {
  it("accepts only matching test bootstrap and service addresses", () => { isolated(); expect(() => assertIntegrationIsolation()).not.toThrow() })
  it.each([ ["REDIS_URL", "redis://host.docker.internal:6379"], ["ADMIN_EMAIL", "owner@example.com"], ["ADMIN_PASSWORD", ""], ["MEILISEARCH_MASTER_KEY", ""], ["NODE_ENV", "development"], ["SDK_TEST_ENV", ""], ["INTEGRATION_TEST_PROJECT", "ecommerce-starter"], ["NUXT_MEDUSA_URL", "http://host.docker.internal:9000"], ["MEILISEARCH_HOST", "http://host.docker.internal:7700"], ["TEST_STOREFRONT_URL", "http://storefront:4000"], ["NUXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY", "pk_working_store"] ])("rejects unsafe %s before requests", (key, value) => { isolated(); vi.stubEnv(key, value); expect(() => assertIntegrationIsolation()).toThrow("Working-store execution is forbidden") })
  it("rejects a marker from another project", () => { isolated(); files.marker = "another-project"; expect(() => assertIntegrationIsolation()).toThrow() })
  it("rejects absent bootstrap credentials", () => { isolated(); files.key = ""; expect(() => assertIntegrationIsolation()).toThrow() })
})
