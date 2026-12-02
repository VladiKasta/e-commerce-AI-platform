import { z } from "@medusajs/framework/zod"

import { BannerPlacements } from "../models/banner"
import { ContentPublicationStatuses } from "../models/content-page"
import { NavigationLocations } from "../models/navigation-item"
import { pageTemplateSchema } from "../page-templates"

/**
 * Переиспользуемые серверные схемы валидации Content Module (этап 7.4;
 * усилены этапом 7.5 — безопасность контента).
 *
 * Применяются сервисом модуля при всех записях И Admin API этапа 7.5
 * (те же схемы — validateAndTransformBody) как первый контур. Правила:
 * - slug: строгий kebab-case (маска локального источника 7.2 — совместимость
 *   адресов витрины), ≤128, не из зарезервированных имен системных
 *   маршрутов витрины;
 * - URL: только http(s):// или путь от корня сайта (`/…`); javascript:,
 *   data:, vbscript: и прочие схемы отвергаются; protocol-relative URL
 *   (`//…`) и управляющие символы/пробелы отвергаются (браузеры вырезают
 *   из URL табуляцию/переводы строк — обход через кодирование невозможен);
 * - rich text: Markdown без сырого HTML (набор узлов, представимый
 *   CommonMark); адреса ссылок и изображений ВНУТРИ Markdown проверяются
 *   теми же правилами безопасного URL, что и отдельные URL-поля;
 *   Хранение Markdown само по себе НЕ защищает от XSS: итоговый
 *   санитизирующий конвейер Markdown → HTML реализуется на 7.6/7.8;
 * - текстовые поля: без управляющих символов (однострочные — вообще,
 *   многострочные — кроме \t \n \r);
 * - даты расписания баннеров: ISO 8601 (UTC), starts_at <= ends_at;
 * - JSON-поля: строгие типизированные контракты (SEO, hero, блоки,
 *   контакты, соцсети, реквизиты) — неизвестные ключи отвергаются;
 * - медиа-ссылки: файл (id File Module) и alt задаются вместе;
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
/**
 * Символы, недопустимые в URL: любые управляющие (браузеры вырезают
 * \t \n \r из URL — иначе возможен обход `java\tscript:`) и любые
 * пробелы (незакодированный пробел в URL — ошибка кодирования).
 */
const URL_INVALID_CHARS_PATTERN = /[\s\u0000-\u001F\u007F]/
/** Управляющие символы, недопустимые в текстах (кроме \t \n \r). */
const CONTROL_CHARS_PATTERN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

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

/** Однострочный текст: без управляющих символов, включая переводы строк. */
const singleLineText = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => !CONTROL_CHARS_PATTERN.test(value), {
      message: "Управляющие символы не допускаются",
    })
    .refine((value) => !/[\r\n\t]/.test(value), {
      message: "Переводы строк и табуляция не допускаются",
    })

/** Многострочный текст: из управляющих символов допускаются только \t \n \r. */
const multiLineText = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => !CONTROL_CHARS_PATTERN.test(value), {
      message: "Управляющие символы (кроме табуляции и переводов строк) не допускаются",
    })

/** Проверка slug: kebab-case, длина, не зарезервирован. */
export const slugSchema = z
  .string()
  .min(1, "slug обязателен")
  .max(MAX_SLUG_LENGTH, `slug длиннее ${MAX_SLUG_LENGTH} символов`)
  .regex(SLUG_PATTERN, "slug должен быть kebab-case (строчные латинские буквы, цифры, дефисы)")
  .refine((value) => !RESERVED_SLUGS.includes(value), {
    message: "slug зарезервирован за системным маршрутом витрины",
  })

/**
 * Безопасный URL (http(s) или путь от корня); общий предикат для полей и
 * Markdown-ссылок. Переиспользуется публичной проекцией `metadata.seo`
 * (этап 8.4): legacy-значения, не прошедшие проверку, из выдачи вырезаются.
 */
export function isSafeUrl(value: string): boolean {
  return (
    SAFE_URL_PATTERN.test(value) &&
    !value.startsWith("//") &&
    !FORBIDDEN_URL_PATTERN.test(value) &&
    !URL_INVALID_CHARS_PATTERN.test(value)
  )
}

/** Безопасный URL (http(s) или путь от корня). */
export const safeUrlSchema = z
  .string()
  .min(1)
  .max(FIELD_LIMITS.linkUrl)
  .refine((value) => SAFE_URL_PATTERN.test(value), {
    message: "URL должен быть http(s)-адресом или путем от корня сайта (/…)",
  })
  .refine((value) => !value.startsWith("//"), {
    message: "Protocol-relative URL (//…) не допускается: укажите протокол или путь от корня",
  })
  .refine((value) => !FORBIDDEN_URL_PATTERN.test(value), {
    message: "Опасная схема URL запрещена",
  })
  .refine((value) => !URL_INVALID_CHARS_PATTERN.test(value), {
    message: "Управляющие символы и пробелы в URL не допускаются (закодируйте их)",
  })

const optionalSafeUrl = safeUrlSchema.optional()
/** Безопасный URL или явный null («очистить поле» в обновлениях, 7.7). */
const nullableSafeUrl = safeUrlSchema.nullable().optional()

/**
 * Адреса ссылок/изображений внутри Markdown (inline `[…](url)` и
 * ссылки определением `[ref]: url`). Кодовых блоков это тоже касается —
 * документированное ограничение: URL-подобные адреса проверяются по
 * всему телу (KISS; второй (парсерный) контур — санитизатор 7.6/7.8).
 */
const MARKDOWN_INLINE_DESTINATION = /\]\(\s*(?:<([^<>]*)>|([^)\s>]+))/g
const MARKDOWN_REFERENCE_DESTINATION = /^[ \t]{0,3}\[[^\]\n]*\]:\s*(?:<([^<>]*)>|(\S+))/gm

export function markdownLinkDestinations(value: string): string[] {
  const destinations: string[] = []
  for (const match of value.matchAll(MARKDOWN_INLINE_DESTINATION)) {
    destinations.push((match[1] ?? match[2] ?? "").trim())
  }
  for (const match of value.matchAll(MARKDOWN_REFERENCE_DESTINATION)) {
    destinations.push((match[1] ?? match[2] ?? "").trim())
  }
  return destinations
}

/**
 * Поля SEO, общие для контентной схемы (страницы/новости/настройки сайта) и
 * коммерческого контракта `metadata.seo` (этап 8.2): единый формат,
 * вторая несовместимая вариация SEO-метаданных в проекте не создается.
 */
const seoCommonFields = {
  metaTitle: singleLineText(FIELD_LIMITS.metaTitle).optional(),
  metaDescription: singleLineText(FIELD_LIMITS.metaDescription).optional(),
  h1: singleLineText(FIELD_LIMITS.heading).optional(),
  canonicalUrl: optionalSafeUrl,
  robotsIndex: z.boolean().optional(),
  robotsFollow: z.boolean().optional(),
  /** Изображение OG: файл штатного File Module + alt (задаются вместе). */
  ogFileId: z.string().min(1).optional(),
  ogFileAlt: singleLineText(FIELD_LIMITS.label).optional(),
}

/** ogFileId и ogFileAlt задаются вместе (общий предикат SEO-схем). */
function ogPairDefinedTogether(data: {
  ogFileId?: string
  ogFileAlt?: string
}): boolean {
  return !((data.ogFileId && !data.ogFileAlt) || (!data.ogFileId && data.ogFileAlt))
}

/** SEO-контракт контента: формат выровнен с `metadata.seo` этапа 8. */
export const contentSeoSchema = z
  .object(seoCommonFields)
  .strict()
  .refine(ogPairDefinedTogether, {
    message: "OG-изображение: file_id и alt задаются вместе",
  })
  .optional()

/** Markdown без сырого HTML (белый список узлов — CommonMark-представимые). */
const markdownText = (max?: number) => {
  const base = z.string().min(1, "Текст обязателен")
  const sized = max === undefined ? base : base.max(max, `Текст длиннее ${max} символов`)
  return sized
    .refine((value) => !/<\s*\/?\s*[a-zA-Z][^>]*>/.test(value), {
      message: "Сырой HTML в Markdown не допускается: используйте разметку Markdown",
    })
    .refine((value) => !CONTROL_CHARS_PATTERN.test(value), {
      message: "Управляющие символы (кроме табуляции и переводов строк) не допускаются",
    })
    .refine((value) => markdownLinkDestinations(value).every((url) => url === "" || isSafeUrl(url)), {
      message:
        "Адрес ссылки/изображения в Markdown должен быть http(s)-URL или путем от корня сайта; javascript:/data:/protocol-relative и управляющие символы запрещены",
    })
}

export const markdownSchema = markdownText()

/**
 * Максимальная длина SEO-текста коммерческих сущностей (этап 8.2, решение
 * №49): 20 000 символов — soft-лимит визуального редактора 7.6; штатное
 * ядро размер jsonb metadata не ограничивает (аудит 8.1: 40 КБ принято),
 * ограничение устанавливает серверный контракт.
 */
export const SEO_TEXT_LIMIT = 20_000

/** Расположение SEO-текста относительно основного содержимого. */
export const SEO_TEXT_POSITIONS = ["before", "after"] as const

/**
 * Коммерческий SEO-контракт — `metadata.seo` товаров/категорий/коллекций
 * (этап 8.2, решение №49): общие поля контентной схемы + расширенный
 * SEO-контент. Применяется middleware штатных Admin-маршрутов записи
 * (backend/src/api/middlewares/seo-metadata.ts) и обязателен для
 * внутренних программных записей `metadata.seo`.
 *
 * Семантика значений ключа `seo` (merge-семантика ядра, аудит 8.1):
 * объект — атомарная замена; `""` — удаление ключа; `null` — явная
 * очистка (штатный MetadataForm передает null-значения как есть);
 * отсутствие — не SEO-операция.
 */
const commerceSeoObjectSchema = z
  .object({
    ...seoCommonFields,
    seoText: markdownText(SEO_TEXT_LIMIT).optional(),
    seoTextPosition: z.enum(SEO_TEXT_POSITIONS).optional(),
  })
  .strict()
  .refine(ogPairDefinedTogether, {
    message: "OG-изображение: file_id и alt задаются вместе",
  })

export const commerceSeoSchema = commerceSeoObjectSchema.optional()

/** Коммерческий SEO-объект после валидации (тип для 8.3–8.4). */
export type CommerceSeoValue = z.infer<typeof commerceSeoObjectSchema>

const publicationStatusSchema = z.enum(ContentPublicationStatuses).optional()

/** Редакционная дата публикации (ISO 8601, UTC); автоматически — первая publish. */
const publishedAtSchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: "published_at должен быть датой ISO 8601",
  })
  .nullable()
  .optional()

/** Создание информационной страницы (template опционален: отсутствие = default). */
export const createContentPageSchema = z
  .object({
    slug: slugSchema,
    title: singleLineText(FIELD_LIMITS.title),
    body: markdownSchema,
    form_slugs: z.array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100)).max(10).refine(v => new Set(v).size === v.length).optional(),
    status: publicationStatusSchema,
    published_at: publishedAtSchema,
    template: pageTemplateSchema.optional(),
    seo: contentSeoSchema,
  })
  .strict()

/** Обновление информационной страницы (частичное; template отсутствует = не менять). */
export const updateContentPageSchema = z
  .object({
    slug: slugSchema.optional(),
    title: singleLineText(FIELD_LIMITS.title).optional(),
    body: markdownSchema.optional(),
    form_slugs: z.array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100)).max(10).refine(v => new Set(v).size === v.length).optional(),
    status: publicationStatusSchema,
    published_at: publishedAtSchema,
    template: pageTemplateSchema.optional(),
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
    title: singleLineText(FIELD_LIMITS.title).optional(),
    image_file_id: z.string().min(1),
    image_alt: singleLineText(FIELD_LIMITS.label),
    mobile_image_file_id: z.string().min(1).optional(),
    mobile_image_alt: singleLineText(FIELD_LIMITS.label).optional(),
    text: multiLineText(2000).optional(),
    link_url: optionalSafeUrl,
    link_label: singleLineText(FIELD_LIMITS.label).optional(),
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
  .refine(
    (data) =>
      !((data.mobile_image_file_id && !data.mobile_image_alt) || (!data.mobile_image_file_id && data.mobile_image_alt)),
    {
      message: "Мобильное изображение баннера: file_id и alt задаются вместе",
    }
  )

/**
 * Обновление баннера (частичное). Опциональные поля допускают null —
 * «очистить поле» (мобильное изображение, текст, ссылка, расписание);
 * null ≠ undefined: undefined — «не менять», null — «убрать значение»
 * (контракт Admin UI 7.7).
 */
export const updateBannerSchema = z
  .object({
    slug: slugSchema.optional(),
    title: singleLineText(FIELD_LIMITS.title).nullable().optional(),
    image_file_id: z.string().min(1).optional(),
    image_alt: singleLineText(FIELD_LIMITS.label).optional(),
    mobile_image_file_id: z.string().min(1).nullable().optional(),
    mobile_image_alt: singleLineText(FIELD_LIMITS.label).nullable().optional(),
    text: multiLineText(2000).nullable().optional(),
    link_url: nullableSafeUrl,
    link_label: singleLineText(FIELD_LIMITS.label).nullable().optional(),
    placement: z.enum(BannerPlacements).optional(),
    sort_order: z.number().int().optional(),
    starts_at: scheduleDateSchema.nullable().optional(),
    ends_at: scheduleDateSchema.nullable().optional(),
    is_active: z.boolean().optional(),
  })
  .strict()
  .refine((data) => !(data.starts_at && data.ends_at && Date.parse(data.starts_at) > Date.parse(data.ends_at)), {
    message: "starts_at позже ends_at — баннер никогда не показался бы",
  })
  .refine((data) => {
    const fileId = data.mobile_image_file_id ?? null
    const alt = data.mobile_image_alt ?? null
    return (fileId !== null) === (alt !== null)
  }, {
    message: "Мобильное изображение баннера: file_id и alt задаются вместе",
  })

/** Создание новости. */
export const createContentNewsSchema = z
  .object({
    slug: slugSchema,
    title: singleLineText(FIELD_LIMITS.title),
    excerpt: singleLineText(FIELD_LIMITS.excerpt).optional(),
    body: markdownSchema,
    form_slugs: z.array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100)).max(10).refine(v => new Set(v).size === v.length).optional(),
    cover_file_id: z.string().min(1).optional(),
    cover_alt: singleLineText(FIELD_LIMITS.label).optional(),
    category_id: z.string().min(1).optional(),
    status: publicationStatusSchema,
    published_at: publishedAtSchema,
    seo: contentSeoSchema,
  })
  .strict()
  .refine((data) => !((data.cover_file_id && !data.cover_alt) || (!data.cover_file_id && data.cover_alt)), {
    message: "Обложка новости: file_id и alt задаются вместе",
  })

/**
 * Обновление новости (частичное). Презентационные поля допускают null —
 * «очистить поле» (обложка, анонс); null ≠ undefined: undefined — «не
 * менять», null — «убрать значение» (контракт Admin UI 7.7).
 */
export const updateContentNewsSchema = z
  .object({
    slug: slugSchema.optional(),
    title: singleLineText(FIELD_LIMITS.title).optional(),
    excerpt: singleLineText(FIELD_LIMITS.excerpt).nullable().optional(),
    body: markdownSchema.optional(),
    form_slugs: z.array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100)).max(10).refine(v => new Set(v).size === v.length).optional(),
    cover_file_id: z.string().min(1).nullable().optional(),
    cover_alt: singleLineText(FIELD_LIMITS.label).nullable().optional(),
    category_id: z.string().min(1).nullable().optional(),
    status: publicationStatusSchema,
    published_at: publishedAtSchema,
    seo: contentSeoSchema,
  })
  .strict()
  .refine((data) => {
    const fileId = data.cover_file_id ?? null
    const alt = data.cover_alt ?? null
    return (fileId !== null) === (alt !== null)
  }, {
    message: "Обложка новости: file_id и alt задаются вместе",
  })

/** Создание/обновление категории новостей. description: null — «очистить» (7.7). */
export const newsCategorySchema = z
  .object({
    slug: slugSchema.optional(),
    title: singleLineText(FIELD_LIMITS.title).optional(),
    description: multiLineText(2000).nullable().optional(),
    rank: z.number().int().optional(),
    is_visible: z.boolean().optional(),
  })
  .strict()

/**
 * Hero главной страницы (типизированный JSON).
 * Ссылки на категории/коллекции — URL/хэндлы, без дублирования коммерческих
 * сущностей. Изображение hero: файл и alt задаются вместе.
 */
export const homeHeroSchema = z
  .object({
    title: singleLineText(FIELD_LIMITS.title).optional(),
    subtitle: multiLineText(512).optional(),
    imageFileId: z.string().min(1).optional(),
    imageAlt: singleLineText(FIELD_LIMITS.label).optional(),
    ctaUrl: optionalSafeUrl,
    ctaLabel: singleLineText(FIELD_LIMITS.label).optional(),
  })
  .strict()
  .refine((data) => !((data.imageFileId && !data.imageAlt) || (!data.imageFileId && data.imageAlt)), {
    message: "Изображение hero: file_id и alt задаются вместе",
  })
  .optional()

/** Закрытый набор блоков главной (без конструктора страниц). */
export const homeBlockSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("text"),
      heading: singleLineText(FIELD_LIMITS.heading).optional(),
      text: markdownSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("image"),
      imageFileId: z.string().min(1),
      imageAlt: singleLineText(FIELD_LIMITS.label),
      url: optionalSafeUrl,
      caption: singleLineText(FIELD_LIMITS.label).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("link"),
      label: singleLineText(FIELD_LIMITS.label),
      url: safeUrlSchema,
      note: singleLineText(FIELD_LIMITS.label).optional(),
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
    label: singleLineText(FIELD_LIMITS.label),
    url: safeUrlSchema,
    sort_order: z.number().int().optional(),
    is_visible: z.boolean().optional(),
    parent_id: z.string().min(1).optional(),
  })
  .strict()

/**
 * Обновление пункта навигации (частичное): location/label/url опциональны,
 * parent_id = null снимает родителя (перенос на верхний уровень).
 */
export const updateNavigationItemSchema = navigationItemSchema.partial().extend({
  parent_id: z.string().min(1).nullable().optional(),
})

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
    phone: singleLineText(64).optional(),
    email: z.string().email().max(255).optional(),
    address: multiLineText(512).optional(),
  })
  .strict()
  .optional()

/** Соцсети: массив { platform, url }. */
export const siteSocialsSchema = z
  .array(
    z
      .object({
        platform: singleLineText(64),
        url: safeUrlSchema,
      })
      .strict()
  )
  .optional()

/** Юридическая информация — только презентационные поля, без секретов. */
export const siteLegalSchema = z
  .object({
    legalName: singleLineText(255).optional(),
    legalAddress: multiLineText(512).optional(),
    inn: singleLineText(32).optional(),
    note: multiLineText(2000).optional(),
  })
  .strict()
  .optional()

/** Глобальные SEO-шаблоны настроек сайта. */
export const siteSeoDefaultsSchema = z
  .object({
    metaTitleTemplate: singleLineText(FIELD_LIMITS.metaTitle).optional(),
    metaDescription: singleLineText(FIELD_LIMITS.metaDescription).optional(),
    ogFileId: z.string().min(1).optional(),
    ogFileAlt: singleLineText(FIELD_LIMITS.label).optional(),
  })
  .strict()
  .refine((data) => !((data.ogFileId && !data.ogFileAlt) || (!data.ogFileId && data.ogFileAlt)), {
    message: "OG-изображение настроек: file_id и alt задаются вместе",
  })
  .optional()

/**
 * Глобальные настройки сайта (singleton; upsert). Медиа-поля и график
 * допускают null — «очистить поле» (контракт Admin UI 7.7); null ≠
 * undefined: undefined — «не менять», null — «убрать значение».
 */
export const siteSettingsSchema = z
  .object({
    logo_file_id: z.string().min(1).nullable().optional(),
    logo_alt: singleLineText(FIELD_LIMITS.label).nullable().optional(),
    favicon_file_id: z.string().min(1).nullable().optional(),
    favicon_alt: singleLineText(FIELD_LIMITS.label).nullable().optional(),
    contacts: siteContactsSchema,
    hours: multiLineText(512).nullable().optional(),
    socials: siteSocialsSchema,
    legal: siteLegalSchema,
    seo: siteSeoDefaultsSchema,
  })
  .strict()
  .refine((data) => {
    const fileId = data.logo_file_id ?? null
    const alt = data.logo_alt ?? null
    return (fileId !== null) === (alt !== null)
  }, {
    message: "Логотип: file_id и alt задаются вместе",
  })
  .refine((data) => {
    const fileId = data.favicon_file_id ?? null
    const alt = data.favicon_alt ?? null
    return (fileId !== null) === (alt !== null)
  }, {
    message: "Favicon: file_id и alt задаются вместе",
  })
