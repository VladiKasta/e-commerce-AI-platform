/**
 * Проверка поставляемого демонстрационного контента (этап 7.2).
 *
 * Тест read-only: работает с фактически отгружаемым набором файлов
 * storefront/content/ и storefront/public/content/ и не изменяет их.
 * Гарантирует, что демо-набор валиден по правилам источника: обязательные
 * поля, опубликованные записи, ссылки медиа ведут на реальные файлы.
 */
import { describe, expect, it } from "vitest"
import { existsSync } from "node:fs"
import { join, resolve } from "node:path"
import type { ContentMedia, NewsArticle } from "#shared/types/content"
import { createLocalContentSource } from "../../server/utils/content/local-content-source"

// Демонстрационный контент витрины: cwd витрины содержит content/ и public/.
const contentDir = resolve(process.cwd(), "content")
const publicDir = resolve(process.cwd(), "public")

const content = createLocalContentSource()

function assertMediaExists(media: ContentMedia | undefined, owner: string): void {
  if (media === undefined) return
  if (!media.url.startsWith("/")) return // http(s) — внешние файлы не проверяем
  expect(media.alt, `${owner}: alt обязателен`).not.toBe("")
  expect(
    existsSync(join(publicDir, media.url)),
    `${owner}: файл медиа ${media.url} существует в public/`
  ).toBe(true)
}

describe("демонстрационные информационные страницы", () => {
  it("все пять страниц читаются и валидны", async () => {
    const slugs = ["about", "contacts", "delivery", "payment", "privacy"]
    for (const slug of slugs) {
      const page = await content.getPage(slug)
      expect(page, `страница ${slug}`).not.toBeNull()
      expect(page?.title).not.toBe("")
      expect(page?.body.length).toBeGreaterThan(50)
      expect(page?.publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    }
  })

  it("юридический текст обозначен как демонстрационный шаблон", async () => {
    const privacy = await content.getPage("privacy")
    expect(privacy?.body).toContain("Демонстрационный шаблон")
    expect(privacy?.body).toContain("не юридический документ")
  })

  it("страницы доставки и оплаты согласованы с демо-способами backend", async () => {
    const delivery = await content.getPage("delivery")
    expect(delivery?.body).toContain("5000")
    expect(delivery?.body).toContain("990")
    expect(delivery?.body).toContain("0 ₽")

    const payment = await content.getPage("payment")
    expect(payment?.body.toLowerCase()).toContain("при получении")
  })

  it("шаблоны страниц (7.9): у каждой страницы template; демо-значения зеркалят seed", async () => {
    for (const slug of ["about", "contacts", "delivery", "payment", "privacy"]) {
      const page = await content.getPage(slug)
      expect(page?.template, `страница ${slug}`).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    }
    // Явные значения демо-набора (совпадают с seed-content.ts).
    expect((await content.getPage("delivery"))?.template).toBe("sidebar")
    expect((await content.getPage("privacy"))?.template).toBe("full-width")
    // Файлы без template — default (обратная совместимость старых файлов).
    expect((await content.getPage("about"))?.template).toBe("default")
    expect((await content.getPage("contacts"))?.template).toBe("default")
    expect((await content.getPage("payment"))?.template).toBe("default")
  })
})

describe("демонстрационные новости и категории", () => {
  it("опубликовано три новости, свежая — первой; у рубрицированных рубрика разрешена", async () => {
    const list = await content.listNews()
    expect(list.total).toBe(3)
    expect(list.items).toHaveLength(3)
    expect(list.items[0]?.slug).toBe("chernaya-pyatnitsa-v-demo-store")

    const latest: NewsArticle | undefined = list.items[0]
    expect(latest?.category).toEqual({ slug: "promotions", title: "Акции и события" })
    expect(latest?.excerpt).toBeTruthy()
    assertMediaExists(latest?.cover, "news/chernaya-pyatnitsa-v-demo-store.md")
  })

  it("черновик-пример поставляется, но не публикуется", async () => {
    expect(existsSync(join(contentDir, "news", "gastrofestival-v-magazine.md"))).toBe(true)
    expect(await content.getNewsArticle("gastrofestival-v-magazine")).toBeNull()
    const list = await content.listNews()
    expect(list.items.some((n) => n.slug === "gastrofestival-v-magazine")).toBe(false)
  })

  it("две категории новостей, отсортированные по slug", async () => {
    expect(await content.listNewsCategories()).toEqual([
      { slug: "company", title: "Компания" },
      { slug: "promotions", title: "Акции и события" },
    ])
  })

  it("фильтр по демо-категории возвращает записи этой рубрики", async () => {
    const company = await content.listNews({ category: "company" })
    expect(company.total).toBe(1)
    expect(company.items[0]?.slug).toBe("zapustili-ekspress-dostavku")
  })
})

describe("демонстрационные баннеры и контент главной", () => {
  it("на фиксированном моменте времени активны оба баннера в порядке sortOrder", async () => {
    const fixedNow = createLocalContentSource({ contentDir, now: () => new Date("2026-11-25T12:00:00Z") })
    const banners = await fixedNow.getBanners({ placement: "home-top" })
    expect(banners.map((b) => b.slug)).toEqual(["black-friday", "express-delivery"])

    for (const banner of banners) {
      assertMediaExists(banner.image, `banners/${banner.slug}.json`)
      expect(banner.linkUrl).toMatch(/^(https?:\/\/|\/)/)
    }
  })

  it("баннер без расписания активен всегда; акционный — только в своем окне", async () => {
    const realNow = await content.getBanners({ placement: "home-top" })
    expect(realNow.some((b) => b.slug === "express-delivery")).toBe(true)
    // Реальные часы: black-friday активен только до 2026-12-01 — проверки ниже от даты прогона не зависят.
    const late = createLocalContentSource({ contentDir, now: () => new Date("2026-12-02T00:00:00Z") })
    expect((await late.getBanners({ placement: "home-top" })).map((b) => b.slug)).toEqual([
      "express-delivery",
    ])
  })

  it("контент главной: hero с медиа, два текстовых блока и блок-ссылка", async () => {
    const home = await content.getHomeContent()
    expect(home).not.toBeNull()
    expect(home?.hero?.title).toBe("Demo Store")
    expect(home?.hero?.ctaUrl).toBe("/catalog")
    assertMediaExists(home?.hero?.image, "home.json")
    expect(home?.blocks).toHaveLength(3)
    expect(home?.blocks.filter((block) => block.type === "text")).toHaveLength(2)
    const linkBlock = home?.blocks.find((block) => block.type === "link")
    expect(linkBlock).toEqual({
      type: "link",
      label: "Новости магазина",
      url: "/news",
      note: "Акции, обновления и события",
    })
  })

  it("демонстрационные меню навигации (паритет с seed Content Module)", async () => {
    const header = await content.getNavigation("header")
    expect(header).not.toBeNull()
    expect(header?.location).toBe("header")
    expect(header?.items.map((item) => item.label)).toEqual(["Каталог", "Доставка и оплата", "Новости", "Контакты"])
    const delivery = header?.items.find((item) => item.label === "Доставка и оплата")
    expect(delivery?.children?.map((child) => child.label)).toEqual(["Доставка", "Оплата"])

    const footer = await content.getNavigation("footer")
    expect(header, "файл navigation/header.json").not.toBeNull()
    expect(footer?.location).toBe("footer")
    expect(footer?.items[0]?.label).toBe("Информация")
    expect(footer?.items[0]?.children?.map((child) => child.label)).toEqual([
      "О компании",
      "Политика конфиденциальности",
    ])
  })

  it("демонстрационные настройки сайта: презентационные поля и глобальные SEO-шаблоны", async () => {
    const settings = await content.getSiteSettings()
    expect(settings).not.toBeNull()
    assertMediaExists(settings?.logo, "site-settings.json")
    expect(settings?.contacts?.email).toBe("info@example.com")
    expect(settings?.hours).toContain("10:00")
    expect(settings?.socials).toEqual([{ platform: "telegram", url: "https://t.me/example" }])
    expect(settings?.seo?.metaTitleTemplate).toBe("%s — Demo Store")
    expect(JSON.stringify(settings).toLowerCase()).not.toContain("secret")
  })

  it("баннеры содержат подписи кнопок (аддитивные поля 7.8)", async () => {
    const fixedNow = createLocalContentSource({ contentDir, now: () => new Date("2026-11-25T12:00:00Z") })
    const banners = await fixedNow.getBanners({ placement: "home-top" })
    expect(banners.find((b) => b.slug === "black-friday")?.linkLabel).toBe("Смотреть акцию")
    expect(banners.find((b) => b.slug === "express-delivery")?.linkLabel).toBe("Условия доставки")
  })

  it("все локальные медиа контента физически поставляются", async () => {
    const banners = await content.getBanners()
    for (const banner of banners) assertMediaExists(banner.image, `banners/${banner.slug}.json`)
    const news = await content.listNews({ limit: 100 })
    for (const article of news.items) assertMediaExists(article.cover, `news/${article.slug}.md`)
  })
})
