/**
 * Unit-тесты кеша публичных DTO Store API контента (этап 7.8) — собственная
 * логика backend: обертка cachedResponse/cachedResponseBounded (попадание,
 * промах+запись, fail-open при отказе Cache Module, TTL), карта ключей
 * инвалидации и TTL кеша баннеров по границам расписания.
 * Внутренности Redis/Cache Module не тестируются (принцип 11 AGENTS.md);
 * живые проверки инвалидации — store-content-cache.spec.ts (интеграционный).
 */
import { describe, expect, it } from "vitest"

type BackendExports = Record<string, unknown>
async function importBackend(relPath: string): Promise<BackendExports> {
  const backendSrc = process.env.BACKEND_SRC_DIR ?? "/server/repo/backend/src"
  return (await import(`${backendSrc}/${relPath}`)) as BackendExports
}

/** Фальшивый Cache Module с программируемым поведением. */
function fakeCache(initial: Record<string, unknown> = {}) {
  const store = new Map<string, { value: unknown; ttl?: number }>(Object.entries(initial))
  const calls: Array<{ op: "get" | "set" | "invalidate"; key: string; ttl?: number }> = []
  return {
    calls,
    store,
    service: {
      async get<T>(key: string): Promise<T | null> {
        calls.push({ op: "get", key })
        const hit = store.get(key)
        return hit === undefined ? null : (hit.value as T)
      },
      async set(key: string, data: Record<string, unknown>, ttl?: number): Promise<void> {
        calls.push({ op: "set", key, ttl })
        store.set(key, { value: data, ttl })
      },
      async invalidate(key: string): Promise<void> {
        calls.push({ op: "invalidate", key })
        for (const stored of [...store.keys()]) {
          if (stored === key || (key.endsWith("*") && stored.startsWith(key.slice(0, -1)))) {
            store.delete(stored)
          }
        }
      },
    },
  }
}

function scopeWith(cache: unknown, logger?: { warn(message: string): void }) {
  return {
    resolve<T>(key: string): T {
      if (key === "cache") return cache as T
      if (key === "logger") return (logger ?? console) as T
      throw new Error("нет зависимости: " + key)
    },
  }
}

const computeOf = (value: unknown, marker = {}) => async () => ({ value, marker })

describe("cachedResponse: попадание и промах", () => {
  it("промах → compute + запись конверта с TTL; попадание → без compute", async () => {
    const mod = await importBackend("api/store/content/cache.ts")
    const cachedResponse = mod.cachedResponse as (
      scope: unknown, key: string, ttl: number, compute: () => Promise<unknown>
    ) => Promise<unknown>
    const contentCacheKeys = mod.contentCacheKeys as Record<string, string>

    const cache = fakeCache()
    const scope = scopeWith(cache.service)
    let computes = 0

    const first = await cachedResponse(scope, contentCacheKeys.home, 60, async () => {
      computes += 1
      return { blocks: [] }
    })
    expect(first).toEqual({ blocks: [] })
    expect(computes).toBe(1)
    expect(cache.calls.filter((c) => c.op === "set")).toEqual([
      { op: "set", key: contentCacheKeys.home, ttl: 60 },
    ])

    const second = await cachedResponse(scope, contentCacheKeys.home, 60, async () => {
      computes += 1
      return { blocks: ["другие"] }
    })
    expect(second).toEqual({ blocks: [] })
    expect(computes).toBe(1)
  })

  it("ttl<=0 — кеш выключен: всегда compute, обращений к кешу нет", async () => {
    const mod = await importBackend("api/store/content/cache.ts")
    const cachedResponse = mod.cachedResponse as (
      scope: unknown, key: string, ttl: number, compute: () => Promise<unknown>
    ) => Promise<unknown>
    const cache = fakeCache()
    const scope = scopeWith(cache.service)
    let computes = 0
    await cachedResponse(scope, "k", 0, async () => (computes += 1))
    await cachedResponse(scope, "k", 0, async () => (computes += 1))
    expect(computes).toBe(2)
    expect(cache.calls.length).toBe(0)
  })

  it("compute бросил (404 singleton) — ничего не записывается", async () => {
    const mod = await importBackend("api/store/content/cache.ts")
    const cachedResponse = mod.cachedResponse as (
      scope: unknown, key: string, ttl: number, compute: () => Promise<unknown>
    ) => Promise<unknown>
    const cache = fakeCache()
    const scope = scopeWith(cache.service)
    await expect(
      cachedResponse(scope, "home", 60, async () => {
        throw new Error("not_found")
      })
    ).rejects.toThrow("not_found")
    expect(cache.calls.filter((c) => c.op === "set")).toHaveLength(0)
  })

  it("отказ Cache Module при чтении/записи — fail-open: контент доступен", async () => {
    const mod = await importBackend("api/store/content/cache.ts")
    const cachedResponse = mod.cachedResponse as (
      scope: unknown, key: string, ttl: number, compute: () => Promise<unknown>
    ) => Promise<unknown>
    const warnings: string[] = []
    const broken = {
      async get() {
        throw new Error("redis down")
      },
      async set() {
        throw new Error("redis down")
      },
      async invalidate() {
        throw new Error("redis down")
      },
    }
    const scope = scopeWith(broken, { warn: (m: string) => warnings.push(m) })
    let computes = 0
    const value = await cachedResponse(scope, "home", 60, async () => ({ ok: true, n: (computes += 1) }))
    expect(value).toEqual({ ok: true, n: 1 })
    const again = await cachedResponse(scope, "home", 60, async () => ({ ok: true, n: (computes += 1) }))
    expect(again).toEqual({ ok: true, n: 2 })
    expect(computes).toBe(2)
    expect(warnings.filter((w) => w.includes("кеш недоступен")).length).toBeGreaterThanOrEqual(2)
  })

  it("Cache Module не резолвится — маршрут работает без кеша", async () => {
    const mod = await importBackend("api/store/content/cache.ts")
    const cachedResponse = mod.cachedResponse as (
      scope: unknown, key: string, ttl: number, compute: () => Promise<unknown>
    ) => Promise<unknown>
    const scope = { resolve() { throw new Error("no module") } }
    const value = await cachedResponse(scope, "k", 60, async () => "данные")
    expect(value).toBe("данные")
  })
})

describe("cachedResponseBounded: TTL баннеров", () => {
  it("compute задает TTL; запись получает min(max, ttl); ttl<1 — без записи", async () => {
    const mod = await importBackend("api/store/content/cache.ts")
    const bounded = mod.cachedResponseBounded as (
      scope: unknown, key: string, maxTtl: number, compute: () => Promise<{ value: unknown; ttl: number }>
    ) => Promise<unknown>

    const cache = fakeCache()
    const scope = scopeWith(cache.service)

    // TTL задается compute и не превышает maxTtl (ключи раздельные: фальшивый
    // кеш не истекает сам).
    await bounded(scope, "k1", 60, async () => ({ value: [], ttl: 5 }))
    expect(cache.calls.find((c) => c.op === "set" && c.key === "k1")?.ttl).toBe(5)

    await bounded(scope, "k2", 60, async () => ({ value: [], ttl: 999 }))
    expect(cache.calls.find((c) => c.op === "set" && c.key === "k2")?.ttl).toBe(60)

    const setsBefore = cache.calls.filter((c) => c.op === "set").length
    await bounded(scope, "k3", 60, async () => ({ value: [], ttl: 0 }))
    expect(cache.calls.filter((c) => c.op === "set").length).toBe(setsBefore)
  })

  it("maxTtl<=0 — кеш выключен даже при вычисленном TTL", async () => {
    const mod = await importBackend("api/store/content/cache.ts")
    const bounded = mod.cachedResponseBounded as (
      scope: unknown, key: string, maxTtl: number, compute: () => Promise<{ value: unknown; ttl: number }>
    ) => Promise<unknown>
    const cache = fakeCache()
    const scope = scopeWith(cache.service)
    const value = await bounded(scope, "k", 0, async () => ({ value: "v", ttl: 30 }))
    expect(value).toBe("v")
    expect(cache.calls.length).toBe(0)
  })
})

describe("bannerScheduleTtlSeconds: границы расписания", () => {
  it("TTL ограничен ближайшим началом/окончанием, включая будущие баннеры", async () => {
    const mod = await importBackend("api/store/content/cache.ts")
    const ttl = mod.bannerScheduleTtlSeconds as (
      rows: Array<Record<string, unknown>>, maxTtl: number, now?: number
    ) => number

    const now = Date.parse("2026-11-30T12:00:00Z")
    const rows = [
      { starts_at: "2026-11-30T11:00:00Z", ends_at: "2026-11-30T18:00:00Z" }, // активен, кончается через 6 ч
      { starts_at: "2026-11-30T15:00:00Z", ends_at: null }, // будущий (еще не в ответе)
      { starts_at: null, ends_at: null }, // бессрочный
      { starts_at: "2026-11-29T00:00:00Z", ends_at: "2026-11-29T01:00:00Z" }, // истекший
    ]
    // Ближайшая граница — 15:00 (3 ч): ограничивает TTL снизу max.
    expect(ttl(rows, 14_400, now)).toBe(3 * 3600)
    expect(ttl(rows, 7200, now)).toBe(7200) // max ограничивает
  })

  it("без границ — max; граница на пороге — 0 (не кешируем устаревающий ответ)", async () => {
    const mod = await importBackend("api/store/content/cache.ts")
    const ttl = mod.bannerScheduleTtlSeconds as (
      rows: Array<Record<string, unknown>>, maxTtl: number, now?: number
    ) => number
    const now = Date.parse("2026-11-30T12:00:00Z")

    expect(ttl([], 60, now)).toBe(60)
    expect(ttl([{ starts_at: null, ends_at: null }], 60, now)).toBe(60)
    // Баннер, начинающийся «сейчас», уже активен (границы включительны) —
    // будущей границы нет, обычный TTL.
    expect(ttl([{ starts_at: "2026-11-30T12:00:00Z", ends_at: null }], 60, now)).toBe(60)
    // Баннер, начинающийся через 0.5 с: кешировать ответ без него нельзя —
    // он устареет мгновенно.
    expect(ttl([{ starts_at: "2026-11-30T12:00:00.500Z", ends_at: null }], 60, now)).toBe(0)
  })
})

describe("Карта инвалидации кеша", () => {
  it("события страниц/новостей ничего не инвалидируют; остальные — точечные ключи", async () => {
    const mod = await importBackend("api/store/content/cache.ts")
    const map = mod.contentCacheInvalidationPatterns as Record<string, readonly string[]>
    const prefix = mod.CONTENT_CACHE_PREFIX as string

    expect(map["content-page"]).toEqual([])
    expect(map["content-news"]).toEqual([])
    expect(map["news-category"]).toEqual([`${prefix}:news-categories`])
    expect(map.banner).toEqual([`${prefix}:banners:*`])
    expect(map["content-home"]).toEqual([`${prefix}:home`])
    expect(map["navigation-item"]).toEqual([`${prefix}:navigation:*`])
    expect(map["site-settings"]).toEqual([`${prefix}:site-settings`])
  })

  it("глоб инвалидации удаляет записи баннеров обоих слотов (глобы через SCAN, не KEYS)", async () => {
    const mod = await importBackend("api/store/content/cache.ts")
    const cachedResponse = mod.cachedResponse as (
      scope: unknown, key: string, ttl: number, compute: () => Promise<unknown>
    ) => Promise<unknown>
    const cache = fakeCache()
    const scope = scopeWith(cache.service)

    for (const placement of ["home-top", undefined]) {
      await cachedResponse(
        scope,
        (mod.contentCacheKeys as { banners(p?: string): string }).banners(placement),
        60,
        computeOf([`b-${placement ?? "all"}`])
      )
    }
    expect(cache.store.size).toBe(2)

    const patterns = (mod.contentCacheInvalidationPatterns as Record<string, readonly string[]>).banner
    for (const pattern of patterns) {
      await cache.service.invalidate(pattern)
    }
    expect(cache.store.size).toBe(0)
  })
})
