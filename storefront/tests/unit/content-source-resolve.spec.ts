/**
 * Unit-тесты выбора и фабрики источников контента (этап 7.8).
 *
 * Проверяется собственная логика: разбор CONTENT_SOURCE, fail-fast на
 * недопустимых значениях, требование publishable key для medusa,
 * идентичность методной поверхности обоих источников (единый контракт).
 * Живая Medusa не нужна; создание источника сеть не трогает.
 */
import { describe, expect, it } from "vitest"
import { createContentSource, CONTENT_SOURCE_KINDS } from "../../server/utils/content/resolve-content-source"
import { ContentSourceError } from "../../server/utils/content/content-source"
import type { ContentSource } from "../../server/utils/content/content-source"

const CONTRACT_METHODS = [
  "getPage",
  "listPages",
  "getNewsArticle",
  "listNews",
  "listNewsCategories",
  "getBanners",
  "getHomeContent",
  "getNavigation",
  "getSiteSettings",
] as const

function expectContract(source: ContentSource, kind: "local" | "medusa"): void {
  expect(source.kind).toBe(kind)
  for (const method of CONTRACT_METHODS) {
    expect(typeof source[method], `${kind}.${method}`).toBe("function")
  }
}

describe("createContentSource: выбор источника", () => {
  it("по умолчанию и явный local — локальный источник", () => {
    expectContract(createContentSource({}), "local")
    expectContract(createContentSource({ contentSource: "local" }), "local")
  })

  it("medusa — Medusa-адаптер", () => {
    expectContract(
      createContentSource({
        contentSource: "medusa",
        medusaUrl: "http://medusa:9000",
        publishableKey: "pk_test",
      }),
      "medusa"
    )
  })

  it("значение нечувствительно к регистру и пробелам", () => {
    expectContract(
      createContentSource({
        contentSource: " Medusa ",
        medusaUrl: "http://medusa:9000",
        publishableKey: "pk_test",
      }),
      "medusa"
    )
  })

  it("недопустимое значение — понятная ошибка конфигурации", () => {
    for (const value of ["strapi", "postgres", "cms", "local123", "medusa,local", ""]) {
      try {
        createContentSource({ contentSource: value })
        expect.unreachable(`"${value}" должен был быть отклонен`)
      } catch (error) {
        expect(error).toBeInstanceOf(ContentSourceError)
        expect((error as ContentSourceError).kind).toBe("configuration")
        expect((error as ContentSourceError).message).toContain("CONTENT_SOURCE")
      }
    }
  })

  it("medusa без publishable key — ошибка конфигурации (не скрывается)", () => {
    try {
      createContentSource({ contentSource: "medusa", medusaUrl: "http://medusa:9000" })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ContentSourceError)
      expect((error as ContentSourceError).kind).toBe("configuration")
      expect((error as ContentSourceError).message).toContain("publishable")
    }
  })

  it("реестр допустимых значений — ровно local|medusa", () => {
    expect(CONTENT_SOURCE_KINDS).toEqual(["local", "medusa"])
  })

  it("локальный источник по умолчанию работает без Medusa и ключей", async () => {
    const source = createContentSource({})
    // Каталог контента витрины (fixtures демо-набора) читается без сети.
    const home = await source.getHomeContent()
    expect(home === null || Array.isArray(home.blocks)).toBe(true)
  })
})
