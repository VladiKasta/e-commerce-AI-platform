/**
 * MedusaContentSource (этап 7.8) — серверный адаптер единого контракта
 * ContentSource поверх Store API Content Module (`/store/content/*`, этап 7.5).
 *
 * Транспорт — общий с Commerce Client `createMedusaTransport` (официальный
 * Medusa JS SDK: publishable key, сериализация query, таймаут/отмена,
 * нормализация ошибок в `CommerceError`); HTTP-инфраструктура не дублируется.
 *
 * Принципы:
 *
 * - **только публичный контент**: publishable API key, никаких admin JWT
 *   и секретных ключей; прямых обращений к PostgreSQL нет — источник истины
 *   Medusa, правила публикации и расписание баннеров остаются серверными;
 * - **null ≠ ошибка**: HTTP 404 (черновик/снят с публикации/удаленный/
 *   несуществующий — байт-в-байт одинаковый ответ этапа 7.5) → `null`;
 *   сеть/таймаут/5xx/некорректное тело → типизированная `ContentSourceError`
 *   (витрина отвечает 503 `content_unavailable`, а не ложным 404);
 * - **контракт идентичен локальному источнику**: slug/placement
 *   предварительно проверяются той же маской kebab-case (некорректные —
 *   `null`/пустой результат без запроса), пагинация нормализуется до
 *   отправки (limit 1–100/offset ≥ 0), ошибки источника — только
 *   `ContentSourceError`.
 *
 * Кеш: адаптер сознательно не кеширует — единственный уровень кеша
 * публичных DTO живет в Medusa (штатный Cache Module + инвалидация по
 * событиям `content.*`, этап 7.8); второго независимого кеша нет.
 *
 * Server-only: используется внутренний адрес Medusa (`NUXT_MEDUSA_URL`,
 * Docker-сеть) и не должен импортироваться клиентом.
 */

import type {
  Banner,
  ContentPage,
  HomeContent,
  NewsArticle,
  NewsCategory,
  PaginatedContent,
  SiteNavigation,
  SiteSettings,
} from "#shared/types/content"
import { CommerceError } from "#shared/utils/commerce-error"
import { createMedusaTransport } from "#shared/utils/medusa-transport"
import type { MedusaTransport } from "#shared/utils/medusa-transport"
import {
  ContentSourceError,
  type ContentSource,
  type NavigationLocation,
} from "./content-source"
import { isValidSlug, normalizeListParams } from "./validate"

export interface MedusaContentSourceOptions {
  signal?: AbortSignal
  /** Внутренний адрес Medusa для серверных запросов (`runtimeConfig.medusaUrl`). */
  baseUrl: string
  /** Publishable API key Store API (публичен по определению). */
  publishableKey: string
  /** Таймаут запросов (мс); `0` отключает. */
  timeoutMs?: number
  /** Инъекция транспорта (unit-тесты контракта адаптера). */
  transport?: MedusaTransport
}

/** Минимальные проверки формы ответа: защита от некорректного тела источника. */
function expectObject(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ContentSourceError("invalid_response", `Некорректный ответ источника: ${what} — ожидается объект`)
  }
  return value as Record<string, unknown>
}

function expectArray(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new ContentSourceError("invalid_response", `Некорректный ответ источника: ${what} — ожидается массив`)
  }
  return value
}

function expectPaginatedShape(value: unknown, what: string): {
  items: unknown[]
  total: number
  limit: number
  offset: number
} {
  const record = expectObject(value, what)
  if (
    !Array.isArray(record.items) ||
    typeof record.total !== "number" ||
    typeof record.limit !== "number" ||
    typeof record.offset !== "number"
  ) {
    throw new ContentSourceError("invalid_response", `Некорректный ответ источника: ${what} — нарушена структура пагинации`)
  }
  return { items: record.items, total: record.total, limit: record.limit, offset: record.offset }
}

function expectString(record: Record<string, unknown>, key: string, what: string): string {
  const value = record[key]
  if (typeof value !== "string" || value.length === 0) {
    throw new ContentSourceError("invalid_response", `Некорректный ответ источника: ${what} — поле "${key}" должно быть непустой строкой`)
  }
  return value
}

/** Материализованная DTO страницы: минимальный инвариант контракта витрины. */
function asPage(value: unknown): ContentPage {
  const record = expectObject(value, "страница")
  const page: ContentPage = {
    slug: expectString(record, "slug", "страница"),
    title: expectString(record, "title", "страница"),
    body: expectString(record, "body", "страница"),
    // Шаблон отображения (7.9): Store API всегда возвращает template
    // (default — значение колонки); отсутствие поля — нарушение контракта.
    // Удаленный из реестра идентификатор передается как есть — fallback
    // на витрине, значение в источнике не перезаписывается.
    template: expectString(record, "template", "страница"),
    publishedAt: expectString(record, "publishedAt", "страница"),
    updatedAt: expectString(record, "updatedAt", "страница"),
  }
  if (record.formSlugs !== undefined) page.formSlugs = expectArray(record.formSlugs, "формы страницы").map(v => { if (typeof v !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)) throw new ContentSourceError("invalid_response", "Некорректная ссылка формы"); return v })
  if (record.seo !== undefined) page.seo = record.seo as ContentPage["seo"]
  return page
}

function asNewsArticle(value: unknown): NewsArticle {
  const record = expectObject(value, "новость")
  const article: NewsArticle = {
    slug: expectString(record, "slug", "новость"),
    title: expectString(record, "title", "новость"),
    body: expectString(record, "body", "новость"),
    publishedAt: expectString(record, "publishedAt", "новость"),
    updatedAt: expectString(record, "updatedAt", "новость"),
  }
  if (record.formSlugs !== undefined) article.formSlugs = expectArray(record.formSlugs, "формы новости").map(v => { if (typeof v !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)) throw new ContentSourceError("invalid_response", "Некорректная ссылка формы"); return v })
  if (record.excerpt !== undefined) article.excerpt = record.excerpt as string
  if (record.cover !== undefined) article.cover = record.cover as NewsArticle["cover"]
  if (record.category !== undefined) article.category = record.category as NewsArticle["category"]
  if (record.seo !== undefined) article.seo = record.seo as NewsArticle["seo"]
  return article
}

function asBanner(value: unknown): Banner {
  const record = expectObject(value, "баннер")
  const image = expectObject(record.image, "изображение баннера")
  const banner: Banner = {
    slug: expectString(record, "slug", "баннер"),
    image: {
      url: expectString(image, "url", "изображение баннера"),
      alt: expectString(image, "alt", "изображение баннера"),
    },
    placement: expectString(record, "placement", "баннер"),
  }
  for (const key of ["title", "text", "linkUrl", "linkLabel", "activeFrom", "activeTo"] as const) {
    const value = record[key]
    if (typeof value === "string") {
      banner[key] = value
    }
  }
  if (record.mobileImage !== undefined) banner.mobileImage = record.mobileImage as Banner["mobileImage"]
  if (typeof record.sortOrder === "number") banner.sortOrder = record.sortOrder
  return banner
}

/** CommerceError → типизированная ошибка источника (никогда не «нет материала»). */
function toSourceError(error: unknown): ContentSourceError {
  if (error instanceof CommerceError) {
    if (error.statusCode === 400) {
      return new ContentSourceError("invalid_request", error.message, { cause: error })
    }
    if (error.code === "timeout" || error.statusCode === 504) {
      return new ContentSourceError("timeout", "Medusa не ответила за отведенное время", { cause: error })
    }
    return new ContentSourceError(
      "unavailable",
      "Medusa (источник контента) недоступна",
      { cause: error }
    )
  }
  return new ContentSourceError("unavailable", "Не удалось получить контент из Medusa", { cause: error })
}

function isNotFound(error: unknown): boolean {
  return error instanceof CommerceError && error.statusCode === 404
}

export function createMedusaContentSource(options: MedusaContentSourceOptions): ContentSource {
  const transport: MedusaTransport =
    options.transport ??
    createMedusaTransport({
      baseUrl: options.baseUrl,
      publishableKey: options.publishableKey,
      timeoutMs: options.timeoutMs,
    })

  /** GET, ожидающий успешный ответ; любые сбои — ContentSourceError. */
  async function getJson<T>(path: string, query?: Record<string, unknown>): Promise<T> {
    try {
      return await transport.get<T>(path, { query, signal: options.signal })
    } catch (error) {
      throw toSourceError(error)
    }
  }

  /** GET, отображающий 404 в null (семантика «материала нет»). */
  async function getJsonOrNull<T>(path: string, query?: Record<string, unknown>): Promise<T | null> {
    try {
      return await transport.get<T>(path, { query, signal: options.signal })
    } catch (error) {
      if (isNotFound(error)) return null
      throw toSourceError(error)
    }
  }

  return {
    kind: "medusa",

    async getPage(slug) {
      if (!isValidSlug(slug)) return null
      const body = await getJsonOrNull<unknown>(
        `/store/content/pages/${encodeURIComponent(slug)}`
      )
      return body === null ? null : asPage(body)
    },

    async listPages(params) {
      const { limit, offset } = normalizeListParams(params)
      const body = await getJson<unknown>("/store/content/pages", { limit, offset })
      const page = expectPaginatedShape(body, "список страниц")
      return {
        items: page.items.map(asPage),
        total: page.total,
        limit: page.limit,
        offset: page.offset,
      }
    },

    async getNewsArticle(slug) {
      if (!isValidSlug(slug)) return null
      const body = await getJsonOrNull<unknown>(
        `/store/content/news/${encodeURIComponent(slug)}`
      )
      return body === null ? null : asNewsArticle(body)
    },

    async listNews(params) {
      const { limit, offset } = normalizeListParams(params)
      const category = params?.category
      // Некорректный slug рубрики — пустой результат (семантика 7.2/7.5),
      // без обращения к источнику.
      if (category !== undefined && !isValidSlug(category)) {
        return { items: [], total: 0, limit, offset } satisfies PaginatedContent<NewsArticle>
      }
      const body = await getJson<unknown>("/store/content/news", {
        ...(category !== undefined ? { category } : {}),
        limit,
        offset,
      })
      const page = expectPaginatedShape(body, "список новостей")
      return {
        items: page.items.map(asNewsArticle),
        total: page.total,
        limit: page.limit,
        offset: page.offset,
      }
    },

    async listNewsCategories() {
      const body = await getJson<unknown>("/store/content/news-categories")
      return expectArray(body, "рубрикатор новостей").map((value) => {
        const record = expectObject(value, "категория новостей")
        return {
          slug: expectString(record, "slug", "категория новостей"),
          title: expectString(record, "title", "категория новостей"),
        } satisfies NewsCategory
      })
    },

    async getBanners(params) {
      const placement = params?.placement
      if (placement !== undefined && !isValidSlug(placement)) return []
      const body = await getJson<unknown>("/store/content/banners", {
        ...(placement !== undefined ? { placement } : {}),
      })
      return expectArray(body, "баннеры").map(asBanner)
    },

    async getHomeContent() {
      const body = await getJsonOrNull<unknown>("/store/content/home")
      if (body === null) return null
      const record = expectObject(body, "контент главной")
      const home: HomeContent = {
        blocks: expectArray(record.blocks, "блоки главной").map((block) => {
          const blockRecord = expectObject(block, "блок главной")
          const type = expectString(blockRecord, "type", "блок главной")
          if (type !== "text" && type !== "image" && type !== "link") {
            throw new ContentSourceError("invalid_response", `Некорректный ответ источника: неизвестный тип блока главной "${type}"`)
          }
          return block as HomeContent["blocks"][number]
        }),
      }
      if (record.hero !== undefined) home.hero = record.hero as HomeContent["hero"]
      return home
    },

    async getNavigation(location: NavigationLocation) {
      const body = await getJsonOrNull<unknown>(
        `/store/content/navigation/${encodeURIComponent(location)}`
      )
      if (body === null) return null
      const record = expectObject(body, "меню навигации")
      const navigation: SiteNavigation = {
        location: record.location === "header" || record.location === "footer" ? record.location : "header",
        items: expectArray(record.items, "пункты меню").map((item) => item as SiteNavigation["items"][number]),
      }
      if (navigation.location !== location) {
        throw new ContentSourceError("invalid_response", `Некорректный ответ источника: меню ${location} вернуло location "${String(record.location)}"`)
      }
      return navigation
    },

    async getSiteSettings() {
      const body = await getJsonOrNull<unknown>("/store/content/site-settings")
      if (body === null) return null
      return expectObject(body, "настройки сайта") as unknown as SiteSettings
    },
  }
}
