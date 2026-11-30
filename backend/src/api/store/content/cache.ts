import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

/**
 * Кеш публичных DTO Store API контента (этап 7.8).
 *
 * Единый уровень кеширования V1 — штатный Cache Module Medusa (провайдер
 * `cache-redis`, `medusa-config.ts`): витрина собственного кеша не создает
 * (аудит 7.8 — второй независимый кеш не обоснован). Кешируются ТОЛЬКО
 * публичные ответы Store API; административные ответы, черновики и приватные
 * данные кешем не касаются. Ответы по slug (страницы/новости) и списки
 * страниц/новостей НЕ кешируются сознательно:
 *
 * - публикация/снятие/удаление/переименование видны мгновенно и без
 *   инвалидации, негативный кеш 404 не накапливается (этап 7.8 §11);
 * - ключи списков не ограничены (limit/offset) — пространство ключей
 *   не ограничить (этап 7.8 §9).
 *
 * Кешируются «горячие» данные каждого рендера витрины: навигация, настройки
 * сайта, главная, рубрикатор и баннеры (закрытый набор слотов) — ключей
 * единицы.
 *
 * Инвалидация — подписчик content-events по штатным событиям `content.*`
 * (Event Bus). Асинхронность доставки события и гонка «чтение → изменение →
 * запись устаревшего значения» означают, что согласованность — eventual:
 * окно устаревания ограничено TTL (CONTENT_CACHE_TTL_SECONDS, по умолчанию
 * 60 с). Модель согласованности задокументирована в docs/content.md.
 *
 * Отказ Redis/Cache Module не должен терять контент: любые ошибки кеша
 * обходятся (fail-open) — маршрут читает источник и отвечает без кеша.
 */

/** Префикс ключей контента (v1 — версия схемы кеша). */
export const CONTENT_CACHE_PREFIX = "content:store:v1"

/** TTL по умолчанию (секунды) — перекрывается CONTENT_CACHE_TTL_SECONDS. */
const DEFAULT_TTL_SECONDS = 60
const MAX_TTL_SECONDS = 86_400

/** Ключи кеша маршрутов (используются и подписчиком инвалидации). */
export const contentCacheKeys = {
  home: `${CONTENT_CACHE_PREFIX}:home`,
  siteSettings: `${CONTENT_CACHE_PREFIX}:site-settings`,
  newsCategories: `${CONTENT_CACHE_PREFIX}:news-categories`,
  navigation: (location: string) => `${CONTENT_CACHE_PREFIX}:navigation:${location}`,
  banners: (placement: string | undefined) =>
    `${CONTENT_CACHE_PREFIX}:banners:${placement ?? "all"}`,
} as const

/** Шаблоны инвалидации по объектам Content Module (глобы invalidate()). */
export const contentCacheInvalidationPatterns: Record<string, readonly string[]> = {
  // Страницы и новости по slug и списками не кешируются (мгновенная видимость
  // публикации/снятия/удаления, без негативного кеша 404) — инвалидировать нечего.
  "content-page": [],
  "content-news": [],
  "news-category": [contentCacheKeys.newsCategories],
  banner: [`${CONTENT_CACHE_PREFIX}:banners:*`],
  "content-home": [contentCacheKeys.home],
  "navigation-item": [`${CONTENT_CACHE_PREFIX}:navigation:*`],
  "site-settings": [contentCacheKeys.siteSettings],
}

/** Структурный тип штатного Cache Module (используется как есть, не тестируется). */
interface CacheModuleLike {
  get<T>(key: string): Promise<T | null>
  set(key: string, data: Record<string, unknown>, ttl?: number): Promise<void>
  invalidate(key: string): Promise<void>
}

type ScopeLike = { resolve<T>(key: string): T }

export function resolveContentCache(scope: ScopeLike): CacheModuleLike {
  return scope.resolve<CacheModuleLike>(Modules.CACHE)
}

/**
 * TTL кеша контента (секунды): CONTENT_CACHE_TTL_SECONDS (0 — кеш выключен).
 * Некорректное значение молча заменяется умолчанием — конфигурация
 * валидируется на этапе init (validate-env.mjs), здесь только защита от
 * мусора в рантайме.
 */
export function contentCacheTtlSeconds(): number {
  const raw = process.env.CONTENT_CACHE_TTL_SECONDS
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_TTL_SECONDS
  }
  const value = Number.parseInt(raw, 10)
  if (!Number.isInteger(value) || value < 0 || value > MAX_TTL_SECONDS) {
    return DEFAULT_TTL_SECONDS
  }
  return value
}

/** Обертка значения в кеше: единая форма `Record<string, unknown>`. */
interface CacheEnvelope<T> {
  p: T
}

/**
 * Ответ Store-маршрута из кеша или источника. Semantics:
 *
 * - `ttlSeconds <= 0` — кеш выключен, всегда `compute()`;
 * - ошибка Cache Module (Redis недоступен) — fail-open: `compute()`,
 *   диагностика в лог, доступный контент не теряется;
 * - `compute()` бросил (например 404 singleton-а) — ничего не кешируется:
 *   негативные ответы кешем не покрываются.
 */
export async function cachedResponse<T>(
  scope: ScopeLike,
  key: string,
  ttlSeconds: number,
  compute: () => Promise<T>
): Promise<T> {
  return cachedResponseBounded(
    scope,
    key,
    ttlSeconds,
    async () => ({ value: await compute(), ttl: ttlSeconds })
  )
}

/**
 * Вариант с вычисляемым TTL: `compute` возвращает и значение, и срок
 * записи (например, TTL баннеров ограничен ближайшей границей расписания).
 * TTL вычисляется внутри `compute` — попадание в кеш не требует обращений
 * к источнику. `maxTtlSeconds` — верхняя граница срока записи.
 */
export async function cachedResponseBounded<T>(
  scope: ScopeLike,
  key: string,
  maxTtlSeconds: number,
  compute: () => Promise<{ value: T; ttl: number }>
): Promise<T> {
  if (maxTtlSeconds <= 0) {
    return (await compute()).value
  }

  let cache: CacheModuleLike
  try {
    cache = resolveContentCache(scope)
  } catch {
    return (await compute()).value
  }

  try {
    const hit = await cache.get<CacheEnvelope<T>>(key)
    if (hit !== null && hit !== undefined && "p" in hit) {
      return hit.p
    }
  } catch (error) {
    warnCacheError(scope, key, "чтение", error)
  }

  const { value, ttl } = await compute()
  const effectiveTtl = Math.min(maxTtlSeconds, Math.max(0, Math.floor(ttl)))

  if (effectiveTtl >= 1) {
    try {
      await cache.set(key, { p: value } satisfies CacheEnvelope<T>, effectiveTtl)
    } catch (error) {
      warnCacheError(scope, key, "запись", error)
    }
  }

  return value
}

function warnCacheError(scope: ScopeLike, key: string, operation: string, error: unknown): void {
  try {
    const logger = scope.resolve<{ warn(message: string): void }>(ContainerRegistrationKeys.LOGGER)
    logger.warn(
      `[content] кеш недоступен (${operation} "${key}") — ответ выдан мимо кеша: ${
        error instanceof Error ? error.message : String(error)
      }`
    )
  } catch {
    // Логгер недоступен — молча продолжаем без кеша (fail-open).
  }
}

/**
 * TTL кеша баннеров с учетом расписания (этап 7.8 §12): окно показа
 * включительно по UTC; появление/исчезновение баннера НЕ сопровождается
 * событием изменения модели. Поэтому TTL записи кеша не превышает
 * времени до ближайшей границы показа ЛЮБОГО баннера выборки — включая
 * будущие баннеры, которых еще нет в ответе: запись кеша истекает ровно
 * к границе, следующий запрос пересчитывает ответ с актуальным расписанием.
 *
 * `rows` — строки модели Banner (извлеченные до проекции поля `starts_at`/
 * `ends_at`); фильтр `is_active` — на стороне вызывающего.
 */
export function bannerScheduleTtlSeconds(
  rows: Array<Record<string, unknown>>,
  maxTtlSeconds: number,
  now: number = Date.now()
): number {
  let nearestBoundaryMs = Number.POSITIVE_INFINITY
  for (const row of rows) {
    for (const field of ["starts_at", "ends_at"] as const) {
      const value = row[field]
      if (value === null || value === undefined) continue
      const time = value instanceof Date ? value.getTime() : Date.parse(String(value))
      if (Number.isNaN(time) || time <= now) continue
      if (time < nearestBoundaryMs) nearestBoundaryMs = time
    }
  }

  if (!Number.isFinite(nearestBoundaryMs)) {
    return maxTtlSeconds
  }
  const secondsToBoundary = Math.floor((nearestBoundaryMs - now) / 1000)
  if (secondsToBoundary < 1) {
    // Граница уже практически наступила: не кешируем устаревающий ответ.
    return 0
  }
  return Math.min(maxTtlSeconds, secondsToBoundary)
}
