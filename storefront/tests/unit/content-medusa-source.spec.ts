/**
 * Unit-тесты контракта MedusaContentSource (этап 7.8).
 *
 * Проверяется собственная логика адаптера поверх заглушки транспорта:
 * отображение DTO, семантика null (404), типизированные ошибки источника
 * (сеть/таймаут/400/некорректное тело), предварительная валидация slug,
 * нормализация пагинации и фильтров. Внутренности SDK и HTTP не тестируются.
 * Живые HTTP-проверки того же контракта — content-medusa-adapter.spec.ts.
 */
import { describe, expect, it, vi } from "vitest"
import { createMedusaContentSource } from "../../server/utils/content/medusa-content-source"
import { CommerceError } from "#shared/utils/commerce-error"
import type { MedusaTransport } from "#shared/utils/medusa-transport"

interface RecordedCall {
  path: string
  query?: Record<string, unknown>
}

/** Заглушка транспорта с программируемыми ответами. */
function stubTransport(handlers: Array<{
  path: string
  status: number
  body?: unknown
}>): { transport: MedusaTransport; calls: RecordedCall[] } {
  const calls: RecordedCall[] = []
  const transport: MedusaTransport = {
    async get<T>(path: string, options?: { query?: Record<string, unknown> }): Promise<T> {
      calls.push({ path, query: options?.query })
      const handler = handlers.find((h) => h.path === path)
      if (handler === undefined) {
        throw new CommerceError("Тест: нет заглушки для " + path, { statusCode: 500 })
      }
      if (handler.status !== 200) {
        throw new CommerceError(`HTTP ${handler.status}`, { statusCode: handler.status })
      }
      return handler.body as T
    },
  }
  return { transport, calls }
}

function networkError(): Error {
  return new CommerceError("fetch failed", { code: "medusa_unreachable" })
}

function timeoutError(): CommerceError {
  return new CommerceError("Превышено время ожидания", { statusCode: 504, code: "timeout" })
}

function source(handlers: Array<{ path: string; status: number; body?: unknown }>) {
  const { transport, calls } = stubTransport(handlers)
  return {
    calls,
    content: createMedusaContentSource({
      baseUrl: "http://medusa:9000",
      publishableKey: "pk_test",
      transport,
    }),
  }
}

const PAGE_DTO = {
  slug: "delivery",
  title: "Доставка",
  body: "## Текст",
  template: "sidebar",
  publishedAt: "2026-11-05T00:00:00.000Z",
  updatedAt: "2026-11-05T00:00:00.000Z",
}

const NEWS_DTO = {
  slug: "news-1",
  title: "Новость",
  body: "Текст",
  excerpt: "Анонс",
  publishedAt: "2026-11-12T10:00:00.000Z",
  updatedAt: "2026-11-12T10:00:00.000Z",
}

describe("MedusaContentSource: DTO и null-семантика", () => {
  it("getPage: DTO страницы; 404 → null (не ошибка)", async () => {
    const ok = source([{ path: "/store/content/pages/delivery", status: 200, body: PAGE_DTO }])
    expect(await ok.content.getPage("delivery")).toEqual(PAGE_DTO)

    const missing = source([{ path: "/store/content/pages/none", status: 404, body: null }])
    expect(await missing.content.getPage("none")).toBeNull()
  })

  it("getNewsArticle: DTO новости; 404 → null", async () => {
    const ok = source([{ path: "/store/content/news/news-1", status: 200, body: NEWS_DTO }])
    expect(await ok.content.getNewsArticle("news-1")).toEqual(NEWS_DTO)

    const missing = source([{ path: "/store/content/news/none", status: 404, body: null }])
    expect(await missing.content.getNewsArticle("none")).toBeNull()
  })

  it("getHomeContent/getSiteSettings: 404 singleton-ов → null", async () => {
    const home = source([{ path: "/store/content/home", status: 404, body: null }])
    expect(await home.content.getHomeContent()).toBeNull()

    const settings = source([{ path: "/store/content/site-settings", status: 404, body: null }])
    expect(await settings.content.getSiteSettings()).toBeNull()
  })

  it("getNavigation: DTO меню; пустое меню — легальное состояние", async () => {
    const nav = source([
      {
        path: "/store/content/navigation/header",
        status: 200,
        body: { location: "header", items: [{ label: "Каталог", url: "/catalog" }] },
      },
      {
        path: "/store/content/navigation/footer",
        status: 200,
        body: { location: "footer", items: [] },
      },
    ])
    expect(await nav.content.getNavigation("header")).toEqual({
      location: "header",
      items: [{ label: "Каталог", url: "/catalog" }],
    })
    expect(await nav.content.getNavigation("footer")).toEqual({ location: "footer", items: [] })
  })

  it("getBanners: по placement и без него; некорректный placement — [] без запроса", async () => {
    const banners = source([
      {
        path: "/store/content/banners",
        status: 200,
        body: [
          {
            slug: "b1",
            image: { url: "http://localhost:9000/static/f.png", alt: "Баннер" },
            placement: "home-top",
          },
        ],
      },
    ])
    expect((await banners.content.getBanners({ placement: "home-top" })).map((b) => b.slug)).toEqual(["b1"])
    expect(banners.calls[0].query).toEqual({ placement: "home-top" })
    expect((await banners.content.getBanners()).map((b) => b.slug)).toEqual(["b1"])
    expect(banners.calls[1].query).toEqual({})

    expect(await banners.content.getBanners({ placement: "НЕ-КЕБАБ" })).toEqual([])
    expect(banners.calls.length).toBe(2)
  })
})

describe("MedusaContentSource: пагинация, фильтры и предвалидация", () => {
  it("нормализует limit/offset до запроса (limit>100 → 100, мусор → умолчания)", async () => {
    const { content, calls } = source([
      { path: "/store/content/pages", status: 200, body: { items: [], total: 0, limit: 100, offset: 300 } },
    ])
    await content.listPages({ limit: 500, offset: 300 })
    expect(calls[0].query).toEqual({ limit: 100, offset: 300 })

    await content.listPages({ limit: 0, offset: -1 } as never)
    expect(calls[1].query).toEqual({ limit: 10, offset: 0 })
  })

  it("listNews: category передается; некорректный slug рубрики — пустой результат без запроса", async () => {
    const { content, calls } = source([
      { path: "/store/content/news", status: 200, body: { items: [], total: 0, limit: 10, offset: 0 } },
    ])
    await content.listNews({ category: "company" })
    expect(calls[0].query).toEqual({ category: "company", limit: 10, offset: 0 })

    const empty = await content.listNews({ category: "нет такой" })
    expect(empty).toEqual({ items: [], total: 0, limit: 10, offset: 0 })
    expect(calls.length).toBe(1)
  })

  it("некорректный slug материала — null без запроса (path traversal)", async () => {
    const { content, calls } = source([])
    expect(await content.getPage("../etc/passwd")).toBeNull()
    expect(await content.getPage("UPPER")).toBeNull()
    expect(await content.getNewsArticle("a/b")).toBeNull()
    expect(calls.length).toBe(0)
  })
})

describe("MedusaContentSource: типизированные ошибки источника", () => {
  it("сеть → unavailable; таймаут → timeout (не null и не 404)", async () => {
    const broken = createMedusaContentSource({
      baseUrl: "http://medusa:9000",
      publishableKey: "pk_test",
      transport: {
        get: () => Promise.reject(networkError()),
      },
    })
    await expect(broken.getPage("x")).rejects.toMatchObject({
      name: "ContentSourceError",
      kind: "unavailable",
    })
    await expect(broken.listPages()).rejects.toMatchObject({ kind: "unavailable" })

    const slow = createMedusaContentSource({
      baseUrl: "http://medusa:9000",
      publishableKey: "pk_test",
      transport: { get: () => Promise.reject(timeoutError()) },
    })
    await expect(slow.getPage("x")).rejects.toMatchObject({ kind: "timeout" })
  })

  it("HTTP 400 → invalid_request; 5xx → unavailable", async () => {
    const bad = createMedusaContentSource({
      baseUrl: "http://medusa:9000",
      publishableKey: "pk_test",
      transport: {
        get: (_path: string) =>
          Promise.reject(new CommerceError("Некорректный запрос", { statusCode: 400, code: "bad_request" })),
      },
    })
    await expect(bad.listPages()).rejects.toMatchObject({ kind: "invalid_request" })

    const down = createMedusaContentSource({
      baseUrl: "http://medusa:9000",
      publishableKey: "pk_test",
      transport: {
        get: (_path: string) =>
          Promise.reject(new CommerceError("Ошибка сервера", { statusCode: 500, code: "server_error" })),
      },
    })
    await expect(down.listPages()).rejects.toMatchObject({ kind: "unavailable" })
  })

  it("некорректное тело — invalid_response (контракт DTO нарушен)", async () => {
    const broken = createMedusaContentSource({
      baseUrl: "http://medusa:9000",
      publishableKey: "pk_test",
      transport: {
        get: <T>(path: string) => {
          if (path.startsWith("/store/content/pages/")) {
            return Promise.resolve({ nope: true } as T)
          }
          if (path === "/store/content/pages") {
            return Promise.resolve({ items: "not-array" } as T)
          }
          if (path === "/store/content/home") {
            return Promise.resolve({ blocks: "nope" } as T)
          }
          if (path.startsWith("/store/content/navigation/")) {
            return Promise.resolve({ location: "footer", items: [] } as T)
          }
          return Promise.resolve([] as T)
        },
      },
    })
    await expect(broken.getPage("x")).rejects.toMatchObject({ kind: "invalid_response" })
    await expect(broken.listPages()).rejects.toMatchObject({ kind: "invalid_response" })
    await expect(broken.getHomeContent()).rejects.toMatchObject({ kind: "invalid_response" })
    // Меню другого расположения в ответе — нарушение контракта источника.
    await expect(broken.getNavigation("header")).rejects.toMatchObject({ kind: "invalid_response" })

    // 7.9: страница без template — нарушение контракта DTO (поле всегда
    // заполнено источником: default — значение колонки).
    const noTemplate = createMedusaContentSource({
      baseUrl: "http://medusa:9000",
      publishableKey: "pk_test",
      transport: {
        get: <T>() =>
          Promise.resolve({
            slug: "x",
            title: "X",
            body: "Текст",
            publishedAt: "2026-11-30T00:00:00.000Z",
            updatedAt: "2026-11-30T00:00:00.000Z",
          } as T),
      },
    })
    await expect(noTemplate.getPage("x")).rejects.toMatchObject({ kind: "invalid_response" })
  })
})

describe("MedusaContentSource: контракт идентичен локальному источнику", () => {
  it("методная поверхность — ровно контракт ContentSource", () => {
    const { content } = source([])
    for (const method of [
      "getPage",
      "listPages",
      "getNewsArticle",
      "listNews",
      "listNewsCategories",
      "getBanners",
      "getHomeContent",
      "getNavigation",
      "getSiteSettings",
    ] as const) {
      expect(typeof content[method]).toBe("function")
    }
    expect(content.kind).toBe("medusa")
  })

  it("createMedusaContentSource не выполняет запросов при создании", () => {
    const get = vi.fn()
    createMedusaContentSource({
      baseUrl: "http://medusa:9000",
      publishableKey: "pk_test",
      transport: { get },
    })
    expect(get).not.toHaveBeenCalled()
  })
})
