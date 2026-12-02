import { describe, expect, it } from "vitest"

/** Read-only Nitro layer checks; works against local or Medusa ContentSource. */
const base = process.env.TEST_STOREFRONT_URL!
async function read(path: string) {
  const response = await fetch(`${base}${path}`)
  expect(response.status, path).toBe(200)
  return await response.json() as Record<string, unknown>
}
describe("Content/SEO SDK Nitro bridge — GET only", () => {
  it("страница приходит с безопасным HTML; отсутствующая не становится ошибкой источника", async () => {
    const page = await read("/api/content/pages/about")
    expect((page.page as { slug: string }).slug).toBe("about")
    expect(typeof page.bodyHtml).toBe("string")
    expect(page.bodyHtml).not.toMatch(/<script|onerror=/i)
    expect(await read("/api/content/pages/stage9-missing-content")).toEqual({ page: null, bodyHtml: null })
  })
  it("списки/рубрики/баннеры/главная/меню/настройки используют единый ContentSource", async () => {
    expect(Array.isArray((await read("/api/content/pages?limit=2")).items)).toBe(true)
    expect(Array.isArray((await read("/api/content/news?limit=2")).items)).toBe(true)
    expect(Array.isArray((await read("/api/content/news-categories")).categories)).toBe(true)
    expect(Array.isArray((await read("/api/content/banners")).banners)).toBe(true)
    expect(await read("/api/content/home")).toHaveProperty("home")
    expect(await read("/api/content/navigation/header")).toHaveProperty("navigation")
    expect(await read("/api/content/site-settings")).toHaveProperty("settings")
  })
  it("коммерческий SEO дает sanitized HTML и явно различает отсутствующую сущность", async () => {
    const seo = await read("/api/commerce-seo/product/hudi-polyarnoe")
    expect(seo.notFound).toBe(false)
    expect(typeof seo.seoTextHtml).toBe("string")
    expect(seo.seoTextHtml).not.toMatch(/<script|onerror=/i)
    expect(await read("/api/commerce-seo/product/stage9-missing-product")).toEqual({ seo: null, notFound: true, seoTextHtml: "" })
  })
})
