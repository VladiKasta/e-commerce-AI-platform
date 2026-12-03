import { beforeAll, describe, expect, it } from "vitest"
let normalizePath: (v: string) => string, entityPath: (t: "product" | "category" | "collection" | "page" | "news", v: string) => string, assertAliasPath: (v: string) => void
beforeAll(async () => { ({ normalizePath, entityPath, assertAliasPath } = await import(`${process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"}/modules/url-redirects/utils/paths`)) })
describe("URL redirects: canonical internal paths", () => {
  it.each([["/product/old/", "/product/old"], ["/привет", "/%D0%BF%D1%80%D0%B8%D0%B2%D0%B5%D1%82"], ["/catalog?category=old", "/catalog?category=old"], ["/catalog/?collection=summer", "/catalog?collection=summer"]])("normalizes %s", (input, expected) => expect(normalizePath(input)).toBe(expected))
  it.each(["https://evil.test", "//evil.test", "/\\evil", "/a\r\nLocation:evil", "/a#fragment", "/a/../b", "/%2e%2e/x", "/%2f%2fevil", "/%252fevil", "/%5cevil", "/%", "/a//b", "/catalog?category=x&collection=y", "/catalog?category=x&category=y", "/x?next=https://evil.test", "/catalog?category=hello+world"])('rejects unsafe/ambiguous path %s', value => expect(() => normalizePath(value)).toThrow())
  it.each(["/", "/admin/x", "/api/x", "/checkout", "/robots.txt", "/catalog", "/news"])('protects storefront routes %s', value => expect(() => assertAliasPath(normalizePath(value))).toThrow())
  it("uses the documented storefront URL map", () => {
    expect(["product", "category", "collection", "page", "news"].map(type => entityPath(type as Parameters<typeof entityPath>[0], "old"))).toEqual(["/product/old", "/catalog?category=old", "/catalog?collection=old", "/old", "/news/old"])
  })
})

describe('deferred activation', () => {
  it('does not resolve services or touch URL tables while the module is disabled', async () => {
    const previous = process.env.URL_REDIRECTS_ENABLED
    process.env.URL_REDIRECTS_ENABLED = 'false'
    try {
      const { syncEntityUrls, initializeUrlSnapshots, writeContentUrl, resolveUrlRedirect } = await import(`${process.env.BACKEND_SRC_DIR ?? '/server/repo/backend/src'}/utils/url-redirects`)
      const container = { resolve: () => { throw new Error('Disabled module must not resolve services') } }
      await syncEntityUrls(container, 'page', [{ id: 'existing', slug: 'about' }])
      await initializeUrlSnapshots(container)
      expect(await writeContentUrl(container, 'page', 'about', 'existing', async () => ({ id: 'existing', slug: 'about' }))).toEqual({ id: 'existing', slug: 'about' })
      expect(await resolveUrlRedirect(container, '/old', [])).toEqual({ redirect: null })
    } finally {
      if (previous === undefined) delete process.env.URL_REDIRECTS_ENABLED
      else process.env.URL_REDIRECTS_ENABLED = previous
    }
  })
})
