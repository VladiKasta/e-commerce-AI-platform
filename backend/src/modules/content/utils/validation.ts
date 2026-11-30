import { z } from "@medusajs/framework/zod"

import { BannerPlacements } from "../models/banner"
import { ContentPublicationStatuses } from "../models/content-page"
import { NavigationLocations } from "../models/navigation-item"

/**
 * Переиспользуемые серверные схемы валидации Content Module (этап 7.4).
 *
 * Применяются сервисом модуля при всех записях (а на этапе 7.5 — и Admin API
 * как первый контур). Правила:
 * - slug: строгий kebab-case (маска локального источника 7.2 — совместимость
 *   адресов витрины), ≤128, не из зарезервированных имен системных
 *   маршрутов витрины;
 * - URL: только http(s):// или путь от корня сайта (`/…`); javascript:,
 *   data:, vbscript: и прочие схемы отвергаются;
 * - rich text: Markdown без сырого HTML (набор узлов, представимый
 *   CommonMark). Хранение Markdown само по себе НЕ защищает от XSS:
 *   итоговый санитизирующий конвейер Markdown → HTML реализуется на 7.5/7.8;
 * - даты расписания баннеров: ISO 8601 (UTC), starts_at <= ends_at;
 * - JSON-поля: строгие типизированные контракты (SEO, hero, блоки,
 *   контакты, соцсети, реквизиты) — неизвестные ключи отвергаются;
 * - публичные настройки сайта не содержат секретов (контракт ограничен
 *   презентационными полями).
 */

/** Маска kebab-case — идентична маске локального источника (7.2). */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MAX_SLUG_LENGTH = 128

/**
 * Зарезервированные slug системных маршрутов витрины (этапы 9–10).
 * Страницы получают адреса верхнего уровня, поэтому их slug не должен
 * конфликтовать с системными маршрутами. Список синхронизируется с
 * роутингом витрины (CHANGELOG-заметка — docs/content.md).
 */
export const RESERVED_SLUGS: readonly string[] = [
  "account",
  "api",
  "auth",
  "cart",
  "catalog",
  "categories",
  "checkout",
  "collection",
  "collections",
  "content",
  "favorites",
  "login",
  "logout",
  "news",
  "order",
  "orders",
  "pages",
  "product",
  "products",
  "profile",
  "register",
  "search",
] as const

/** Только http(s)-URL или путь от корня сайта; опасные схемы запрещены. */
const SAFE_URL_PATTERN = /^(https?:\/\/|\/)/
const FORBIDDEN_URL_PATTERN = /^(javascript|data|vbscript|file|about|blob):/i

/** Текстовые лимиты (длина колонок/разумные границы полей). */
export const FIELD_LIMITS = {
  slug: MAX_SLUG_LENGTH,
  title: 255,
  heading: 255,
  label: 255,
  metaTitle: 255,
  metaDescription: 512,
  excerpt: 512,
  linkUrl: 2048,
} as const

/** Проверка slug: kebab-case, длина, не зарезервирован. */
export const slugSchema = z
  .string()
  .min(1, "slug обязателен")
  .max(MAX_SLUG_LENGTH, `slug длиннее ${MAX_SLUG_LENGTH} символов`)
  .regex(SLUG_PATTERN, "slug должен быть kebab-case (строчные латинские буквы, цифры, дефисы)")
  .refine((value) => !RESERVED_SLUGS.includes(value), {
    message: "slug зарезервирован за системным маршрутом витрины",
  })

/** Безопасный URL (http(s) или путь от корня). */
export const safeUrlSchema = z
  .string()
  .min(1)
  .max(FIELD_LIMITS.linkUrl)
  .refine((value) => SAFE_URL_PATTERN.test(value), {
    message: "URL должен быть http(s)-адресом или путем от корня сайта (/…)",
  })
  .refine((value) => !FORBIDDEN_URL_PATTERN.test(value), {
    message: "Опасная схема URL запрещена",
  })

const optionalSafeUrl = safeUrlSchema.optional()

/** SEO-контракт: формат выровнен с будущим `metadata.seo` этапа 8. */
export const contentSeoSchema = z
  .object({
    metaTitle: z.string().min(1).max(FIELD_LIMITS.metaTitle).optional(),
    metaDescription: z.string().min(1).max(FIELD_LIMITS.metaDescription).optional(),
    h1: z.string().min(1).max(FIELD_LIMITS.heading).optional(),
    canonicalUrl: optionalSafeUrl,
    robotsIndex: z.boolean().optional(),
    robotsFollow: z.boolean().optional(),
    /** Изображение OG: id файла штатного File Module. */
    ogFileId: z.string().min(1).optional(),
  })
  .strict()
  .optional()

/** Markdown без сырого HTML (белый список узлов — CommonMark-представимые). */
export const markdownSchema = z
  .string()
  .min(1, "Текст обязателен")
  .refine((value) => !/<\s*\/?\s*[a-zA-Z][^>]*>/.test(value), {
    message: "Сырой HTML в Markdown не допускается: используйте разметку Markdown",
  })

const publicationStatusSchema = z.enum(ContentPublicationStatuses).optional()

/** Редакционная дата публикации (ISO 8601, UTC); автоматически — первая publish. */
const publishedAtSchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "published_at должен быть датой ISO 8601",
  })
  .nullable()
  .optional()

/** Создание информационной страницы. */
export const createContentPageSchema = z.object({
  slug: slugSchema,
  title: z.string().min(1).max(FIELD_LIMITS.title),
  body: markdownSchema,
  status: publicationStatusSchema,
  published_at: publishedAtSchema,
  seo: contentSeoSchema,
})

/** Обновление информационной страницы (частичное). */
export const updateContentPageSchema = z
  .object({
    slug: slugSchema.optional(),
    title: z.string().min(1).max(FIELD_LIMITS.title).optional(),
    body: markdownSchema.optional(),
    status: publicationStatusSchema,
    published_at: publishedAtSchema,
    seo: contentSeoSchema,
  })
  .strict()

/** ISO 8601-дата расписания баннера (UTC). */
const scheduleDateSchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "Дата расписания должна быть ISO 8601",
  })

/** Создание баннера. */
export const createBannerSchema = z
  .object({
    slug: slugSchema,
    title: z.string().min(1).max(FIELD_LIMITS.title).optional(),
    image_file_id: z.string().min(1),
    image_alt: z.string().min(1, "alt изображения обязателен"),
    mobile_image_file_id: z.string().min(1).optional(),
    mobile_image_alt: z.string().min(1).optional(),
    text: z.string().max(2000).optional(),
    link_url: optionalSafeUrl,
    link_label: z.string().max(FIELD_LIMITS.label).optional(),
    placement: z.enum(BannerPlacements).optional(),
    sort_order: z.number().int().optional(),
    starts_at: scheduleDateSchema.optional(),
    ends_at: scheduleDateSchema.optional(),
    is_active: z.boolean().optional(),
  })
  .strict()
  .refine((data) => !(data.starts_at && data.ends_at && Date.parse(data.starts_at) > Date.parse(data.ends_at)), {
    message: "starts_at позже ends_at — баннер никогда не показался бы",
  })

/** Обновление баннера (частичное). */
export const updateBannerSchema = z
  .object({
    slug: slugSchema.optional(),
    title: z.string().min(1).max(FIELD_LIMITS.title).optional(),
    image_file_id: z.string().min(1).optional(),
    image_alt: z.string().min(1).optional(),
    mobile_image_file_id: z.string().min(1).optional(),
    mobile_image_alt: z.string().min(1).optional(),
    text: z.string().max(2000).optional(),
    link_url: optionalSafeUrl,
    link_label: z.string().max(FIELD_LIMITS.label).optional(),
    placement: z.enum(BannerPlacements).optional(),
    sort_order: z.number().int().optional(),
    starts_at: scheduleDateSchema.optional(),
    ends_at: scheduleDateSchema.optional(),
    is_active: z.boolean().optional(),
  })
  .strict()
  .refine((data) => !(data.starts_at && data.ends_at && Date.parse(data.starts_at) > Date.parse(data.ends_at)), {
    message: "starts_at позже ends_at — баннер никогда не показался бы",
  })

/** Создание новости. */
export const createContentNewsSchema = z
  .object({
    slug: slugSchema,
    title: z.string().min(1).max(FIELD_LIMITS.title),
    excerpt: z.string().min(1).max(FIELD_LIMITS.excerpt).optional(),
    body: markdownSchema,
    cover_file_id: z.string().min(1).optional(),
    cover_alt: z.string().min(1).optional(),
    category_id: z.string().min(1).optional(),
    status: publicationStatusSchema,
    published_at: publishedAtSchema,
    seo: contentSeoSchema,
  })
  .strict()
  .refine((data) => !((data.cover_file_id && !data.cover_alt) || (!data.cover_file_id && data.cover_alt)), {
    message: "Обложка новости: file_id и alt задаются вместе",
  })

/** Обновление новости (частичное). */
export const updateContentNewsSchema = z
  .object({
    slug: slugSchema.optional(),
    title: z.string().min(1).max(FIELD_LIMITS.title).optional(),
    excerpt: z.string().min(1).max(FIELD_LIMITS.excerpt).optional(),
    body: markdownSchema.optional(),
    cover_file_id: z.string().min(1).optional(),
    cover_alt: z.string().min(1).optional(),
    category_id: z.string().min(1).nullable().optional(),
    status: publicationStatusSchema,
    published_at: publishedAtSchema,
    seo: contentSeoSchema,
  })
  .strict()
  .refine((data) => !((data.cover_file_id && !data.cover_alt) || (!data.cover_file_id && data.cover_alt)), {
    message: "Обложка новости: file_id и alt задаются вместе",
  })

/** Создание/обновление категории новостей. */
export const newsCategorySchema = z
  .object({
    slug: slugSchema.optional(),
    title: z.string().min(1).max(FIELD_LIMITS.title).optional(),
    description: z.string().max(2000).optional(),
    rank: z.number().int().optional(),
    is_visible: z.boolean().optional(),
  })
  .strict()

/**
 * Hero главной страницы (типизированный JSON).
 * Ссылки на категории/коллекции — URL/хэндлы, без дублирования коммерческих
 * сущностей.
 */
export const homeHeroSchema = z
  .object({
    title: z.string().min(1).max(FIELD_LIMITS.title).optional(),
    subtitle: z.string().max(512).optional(),
    imageFileId: z.string().min(1).optional(),
    imageAlt: z.string().min(1).optional(),
    ctaUrl: optionalSafeUrl,
    ctaLabel: z.string().max(FIELD_LIMITS.label).optional(),
  })
  .strict()
  .optional()

/** Закрытый набор блоков главной (без конструктора страниц). */
export const homeBlockSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("text"),
      heading: z.string().min(1).max(FIELD_LIMITS.heading).optional(),
      text: markdownSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("image"),
      imageFileId: z.string().min(1),
      imageAlt: z.string().min(1),
      url: optionalSafeUrl,
      caption: z.string().max(FIELD_LIMITS.label).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("link"),
      label: z.string().min(1).max(FIELD_LIMITS.label),
      url: safeUrlSchema,
      note: z.string().max(FIELD_LIMITS.label).optional(),
    })
    .strict(),
])

/** Контент главной страницы (hero + блоки). */
export const contentHomeSchema = z
  .object({
    hero: homeHeroSchema,
    blocks: z.array(homeBlockSchema).optional(),
  })
  .strict()

/** Пункт навигации: один уровень вложенности, тот же меню у родителя. */
export const navigationItemSchema = z
  .object({
    location: z.enum(NavigationLocations),
    label: z.string().min(1).max(FIELD_LIMITS.label),
    url: safeUrlSchema,
    sort_order: z.number().int().optional(),
    is_visible: z.boolean().optional(),
    parent_id: z.string().min(1).optional(),
  })
  .strict()

/**
 * Чистая функция правила родителя навигации (unit-тестируется):
 * родитель должен существовать, принадлежать тому же меню и не иметь
 * собственного родителя (максимум один уровень вложенности; циклы
 * невозможны конструктивно).
 */
export interface NavigationParentRow {
  location: string
  parent_id: string | null
}

export function assertNavigationParent(
  parent: NavigationParentRow | null,
  location: string
): string | null {
  if (parent === null) {
    return "Родительский пункт не найден (или удален)"
  }
  if (parent.location !== location) {
    return "Родительский пункт должен принадлежать тому же меню"
  }
  if (parent.parent_id !== null) {
    return "Поддерживается максимум один уровень вложенности"
  }
  return null
}

/** Контакты (публичные настройки). */
export const siteContactsSchema = z
  .object({
    phone: z.string().max(64).optional(),
    email: z.string().email().max(255).optional(),
    address: z.string().max(512).optional(),
  })
  .strict()
  .optional()

/** Соцсети: массив { platform, url }. */
export const siteSocialsSchema = z
  .array(
    z
      .object({
        platform: z.string().min(1).max(64),
        url: safeUrlSchema,
      })
      .strict()
  )
  .optional()

/** Юридическая информация — только презентационные поля, без секретов. */
export const siteLegalSchema = z
  .object({
    legalName: z.string().max(255).optional(),
    legalAddress: z.string().max(512).optional(),
    inn: z.string().max(32).optional(),
    note: z.string().max(2000).optional(),
  })
  .strict()
  .optional()

/** Глобальные SEO-шаблоны настроек сайта. */
export const siteSeoDefaultsSchema = z
  .object({
    metaTitleTemplate: z.string().min(1).max(FIELD_LIMITS.metaTitle).optional(),
    metaDescription: z.string().min(1).max(FIELD_LIMITS.metaDescription).optional(),
    ogFileId: z.string().min(1).optional(),
  })
  .strict()
  .optional()

/** Глобальные настройки сайта (singleton). */
export const siteSettingsSchema = z
  .object({
    logo_file_id: z.string().min(1).optional(),
    logo_alt: z.string().min(1).optional(),
    favicon_file_id: z.string().min(1).optional(),
    contacts: siteContactsSchema,
    hours: z.string().max(512).optional(),
    socials: siteSocialsSchema,
    legal: siteLegalSchema,
    seo: siteSeoDefaultsSchema,
  })
  .strict()
