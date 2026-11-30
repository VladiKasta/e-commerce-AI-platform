/**
 * Валидация и нормализация записей локального источника контента (этап 7.2).
 *
 * Правила едины для всех коллекций:
 * - строгая схема: неизвестные поля делают файл некорректным (защита от
 *   опечаток вида `drafts: true`, которые иначе молоком опубликовали бы черновик);
 * - булевы значения — только настоящие YAML/JSON-булевы (`true`/`false`);
 * - даты — строка ISO 8601 (или нативная дата парсера); нормализуются в UTC;
 * - URL — только `http(s)://` или путь от корня сайта (`/…`).
 *
 * Любое нарушение бросает `ContentFileError`; загрузчик ловит её по каждому
 * файлу отдельно, пишет диагностику и пропускает файл, не падая (решение №45).
 */

import type {
  Banner,
  ContentMedia,
  ContentPage,
  ContentSeo,
  HomeContent,
  HomeHero,
  NewsArticle,
  NewsCategory,
} from "#shared/types/content"

/** Ошибка одного файла контента: загрузчик пропускает файл с диагностикой. */
export class ContentFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ContentFileError"
  }
}

/** Конверт slug: строчные латинские буквы, цифры и дефисы. Блокирует path traversal. */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MAX_SLUG_LENGTH = 128
/** Предел list-запросов: защита от `limit: 100000` на страницах витрины. */
const MAX_LIST_LIMIT = 100
const DEFAULT_LIST_LIMIT = 10
const URL_PATTERN = /^(https?:\/\/|\/)/

export function isValidSlug(value: string): boolean {
  return value.length <= MAX_SLUG_LENGTH && SLUG_PATTERN.test(value)
}

// ── Общие парсеры значений frontmatter/JSON ─────────────────────────────────

function asRecord(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ContentFileError(`${where}: ожидается объект`)
  }
  return value as Record<string, unknown>
}

function assertAllowedKeys(
  record: Record<string, unknown>,
  allowed: readonly string[],
  where: string
): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) {
      throw new ContentFileError(`${where}: неизвестное поле "${key}" (допустимы: ${allowed.join(", ")})`)
    }
  }
}

function requiredString(record: Record<string, unknown>, key: string, where: string): string {
  const value = record[key]
  if (typeof value !== "string" || value.trim() === "") {
    throw new ContentFileError(`${where}: поле "${key}" обязательно и должно быть непустой строкой`)
  }
  return value.trim()
}

function optionalString(record: Record<string, unknown>, key: string, where: string): string | undefined {
  return key in record ? requiredString(record, key, where) : undefined
}

function optionalBoolean(record: Record<string, unknown>, key: string, where: string): boolean | undefined {
  const value = record[key]
  if (value === undefined) return undefined
  if (typeof value !== "boolean") {
    throw new ContentFileError(`${where}: поле "${key}" должно быть булевым (true/false, без кавычек)`)
  }
  return value
}

/** Дата → ISO 8601 UTC. Строка парсится стандартным `Date` (дата без времени = UTC полночь). */
function parseDate(value: unknown, where: string, key: string): string {
  let date: Date
  if (typeof value === "string") {
    date = new Date(value)
  } else if (value instanceof Date) {
    date = value
  } else {
    throw new ContentFileError(`${where}: поле "${key}" должно быть датой ISO 8601 (например, 2026-11-24 или 2026-11-24T10:00:00Z)`)
  }
  if (Number.isNaN(date.getTime())) {
    throw new ContentFileError(`${where}: поле "${key}" не является корректной датой`)
  }
  return date.toISOString()
}

function requiredDate(record: Record<string, unknown>, key: string, where: string): string {
  if (!(key in record)) {
    throw new ContentFileError(`${where}: обязательное поле "${key}" отсутствует`)
  }
  return parseDate(record[key], where, key)
}

function optionalDate(record: Record<string, unknown>, key: string, where: string): string | undefined {
  return key in record ? parseDate(record[key], where, key) : undefined
}

function optionalUrl(record: Record<string, unknown>, key: string, where: string): string | undefined {
  const value = optionalString(record, key, where)
  if (value !== undefined && !URL_PATTERN.test(value)) {
    throw new ContentFileError(`${where}: поле "${key}" должно быть http(s)-URL или путем от корня сайта ("/…")`)
  }
  return value
}

function optionalPositiveInteger(record: Record<string, unknown>, key: string, where: string): number | undefined {
  const value = record[key]
  if (value === undefined) return undefined
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new ContentFileError(`${where}: поле "${key}" должно быть целым числом > 0`)
  }
  return value
}

/** Разобранная запись коллекции вместе с метаданными публикации. */
export interface ContentRecord<T> {
  record: T
  slug: string
  /** Черновики исключаются из публикации целиком: и из списков, и по slug (→ null). */
  draft: boolean
}

function requiredSlug(record: Record<string, unknown>, where: string): string {
  const slug = requiredString(record, "slug", where)
  if (!isValidSlug(slug)) {
    throw new ContentFileError(`${where}: slug "${slug}" должен быть kebab-case (строчные латинские буквы, цифры, дефисы)`)
  }
  return slug
}

// ── Составные поля ───────────────────────────────────────────────────────────

function parseMedia(value: unknown, where: string): ContentMedia {
  const record = asRecord(value, where)
  const url = requiredString(record, "url", where)
  if (!URL_PATTERN.test(url)) {
    throw new ContentFileError(`${where}: url медиа должен быть http(s)-URL или путем от корня сайта ("/…")`)
  }
  const media: ContentMedia = {
    url,
    alt: requiredString(record, "alt", where),
  }
  const width = optionalPositiveInteger(record, "width", where)
  const height = optionalPositiveInteger(record, "height", where)
  if (width !== undefined) media.width = width
  if (height !== undefined) media.height = height
  assertAllowedKeys(record, ["url", "alt", "width", "height"], where)
  return media
}

function optionalMedia(record: Record<string, unknown>, key: string, where: string): ContentMedia | undefined {
  return key in record ? parseMedia(record[key], `${where}.${key}`) : undefined
}

function optionalSeo(record: Record<string, unknown>, where: string): ContentSeo | undefined {
  if (!("seo" in record)) return undefined
  const seoRecord = asRecord(record.seo, `${where}.seo`)
  const seo: ContentSeo = {}
  const metaTitle = optionalString(seoRecord, "metaTitle", `${where}.seo`)
  const metaDescription = optionalString(seoRecord, "metaDescription", `${where}.seo`)
  const h1 = optionalString(seoRecord, "h1", `${where}.seo`)
  const canonicalUrl = optionalUrl(seoRecord, "canonicalUrl", `${where}.seo`)
  const robotsIndex = optionalBoolean(seoRecord, "robotsIndex", `${where}.seo`)
  const robotsFollow = optionalBoolean(seoRecord, "robotsFollow", `${where}.seo`)
  const ogImage = optionalMedia(seoRecord, "ogImage", `${where}.seo`)
  if (metaTitle !== undefined) seo.metaTitle = metaTitle
  if (metaDescription !== undefined) seo.metaDescription = metaDescription
  if (h1 !== undefined) seo.h1 = h1
  if (canonicalUrl !== undefined) seo.canonicalUrl = canonicalUrl
  if (robotsIndex !== undefined) seo.robotsIndex = robotsIndex
  if (robotsFollow !== undefined) seo.robotsFollow = robotsFollow
  if (ogImage !== undefined) seo.ogImage = ogImage
  assertAllowedKeys(
    seoRecord,
    ["metaTitle", "metaDescription", "h1", "ogImage", "canonicalUrl", "robotsIndex", "robotsFollow"],
    `${where}.seo`
  )
  return seo
}

// ── Коллекции ───────────────────────────────────────────────────────────────

const PAGE_KEYS = ["slug", "title", "publishedAt", "updatedAt", "draft", "seo"] as const

/** Информационная страница: Markdown + frontmatter. */
export function validatePage(
  frontmatter: Record<string, unknown>,
  body: string,
  relPath: string
): ContentRecord<ContentPage> {
  assertAllowedKeys(frontmatter, PAGE_KEYS, relPath)
  const slug = requiredSlug(frontmatter, relPath)
  const title = requiredString(frontmatter, "title", relPath)
  const publishedAt = requiredDate(frontmatter, "publishedAt", relPath)
  if (body === "") {
    throw new ContentFileError(`${relPath}: тело страницы пусто`)
  }
  const page: ContentPage = {
    slug,
    title,
    body,
    publishedAt,
    updatedAt: optionalDate(frontmatter, "updatedAt", relPath) ?? publishedAt,
  }
  const seo = optionalSeo(frontmatter, relPath)
  if (seo !== undefined) page.seo = seo
  return { record: page, slug, draft: optionalBoolean(frontmatter, "draft", relPath) ?? false }
}

const NEWS_KEYS = [
  "slug",
  "title",
  "excerpt",
  "cover",
  "category",
  "publishedAt",
  "updatedAt",
  "draft",
  "seo",
] as const

/** Новость: Markdown + frontmatter; рубрикация проверяется по списку категорий. */
export function validateNewsArticle(
  frontmatter: Record<string, unknown>,
  body: string,
  categories: readonly NewsCategory[],
  relPath: string
): ContentRecord<NewsArticle> {
  assertAllowedKeys(frontmatter, NEWS_KEYS, relPath)
  const slug = requiredSlug(frontmatter, relPath)
  const title = requiredString(frontmatter, "title", relPath)
  const publishedAt = requiredDate(frontmatter, "publishedAt", relPath)
  if (body === "") {
    throw new ContentFileError(`${relPath}: тело новости пусто`)
  }
  const article: NewsArticle = {
    slug,
    title,
    body,
    publishedAt,
    updatedAt: optionalDate(frontmatter, "updatedAt", relPath) ?? publishedAt,
  }
  const excerpt = optionalString(frontmatter, "excerpt", relPath)
  if (excerpt !== undefined) article.excerpt = excerpt
  const cover = optionalMedia(frontmatter, "cover", relPath)
  if (cover !== undefined) article.cover = cover
  const seo = optionalSeo(frontmatter, relPath)
  if (seo !== undefined) article.seo = seo
  if ("category" in frontmatter) {
    const categorySlug = requiredString(frontmatter, "category", relPath)
    if (!isValidSlug(categorySlug)) {
      throw new ContentFileError(`${relPath}: категория "${categorySlug}" должна быть slug kebab-case`)
    }
    const category = categories.find((c) => c.slug === categorySlug)
    if (category === undefined) {
      throw new ContentFileError(`${relPath}: категория "${categorySlug}" не найдена в news-categories/`)
    }
    article.category = { ...category }
  }
  return { record: article, slug, draft: optionalBoolean(frontmatter, "draft", relPath) ?? false }
}

const CATEGORY_KEYS = ["slug", "title"] as const

/** Категория новостей: JSON. Черновики не предусмотрены — файл либо есть, либо удален. */
export function validateNewsCategory(data: unknown, relPath: string): ContentRecord<NewsCategory> {
  const record = asRecord(data, relPath)
  assertAllowedKeys(record, CATEGORY_KEYS, relPath)
  const category: NewsCategory = {
    slug: requiredSlug(record, relPath),
    title: requiredString(record, "title", relPath),
  }
  return { record: category, slug: category.slug, draft: false }
}

const BANNER_KEYS = [
  "slug",
  "title",
  "image",
  "linkUrl",
  "placement",
  "sortOrder",
  "draft",
  "activeFrom",
  "activeTo",
] as const

/** Баннер: JSON; слот — slug-like, окно показа проверяется на согласованность. */
export function validateBanner(data: unknown, relPath: string): ContentRecord<Banner> {
  const record = asRecord(data, relPath)
  assertAllowedKeys(record, BANNER_KEYS, relPath)
  const slug = requiredSlug(record, relPath)
  const placement = requiredString(record, "placement", relPath)
  if (!isValidSlug(placement)) {
    throw new ContentFileError(`${relPath}: placement "${placement}" должен быть kebab-case`)
  }
  const banner: Banner = {
    slug,
    image: parseMedia(record.image, `${relPath}.image`),
    placement,
  }
  const title = optionalString(record, "title", relPath)
  if (title !== undefined) banner.title = title
  const linkUrl = optionalUrl(record, "linkUrl", relPath)
  if (linkUrl !== undefined) banner.linkUrl = linkUrl
  const sortOrder = record.sortOrder
  if (sortOrder !== undefined) {
    if (typeof sortOrder !== "number" || !Number.isInteger(sortOrder)) {
      throw new ContentFileError(`${relPath}: поле "sortOrder" должно быть целым числом`)
    }
    banner.sortOrder = sortOrder
  }
  const activeFrom = optionalDate(record, "activeFrom", relPath)
  if (activeFrom !== undefined) banner.activeFrom = activeFrom
  const activeTo = optionalDate(record, "activeTo", relPath)
  if (activeTo !== undefined) banner.activeTo = activeTo
  if (activeFrom !== undefined && activeTo !== undefined && activeFrom > activeTo) {
    throw new ContentFileError(`${relPath}: activeFrom позже activeTo — баннер никогда не показался бы`)
  }
  return { record: banner, slug, draft: optionalBoolean(record, "draft", relPath) ?? false }
}

// ── Главная страница ────────────────────────────────────────────────────────

function parseHero(value: unknown, relPath: string): HomeHero {
  const record = asRecord(value, `${relPath}.hero`)
  const hero: HomeHero = {}
  const title = optionalString(record, "title", `${relPath}.hero`)
  if (title !== undefined) hero.title = title
  const subtitle = optionalString(record, "subtitle", `${relPath}.hero`)
  if (subtitle !== undefined) hero.subtitle = subtitle
  const image = optionalMedia(record, "image", `${relPath}.hero`)
  if (image !== undefined) hero.image = image
  const ctaUrl = optionalUrl(record, "ctaUrl", `${relPath}.hero`)
  if (ctaUrl !== undefined) hero.ctaUrl = ctaUrl
  const ctaLabel = optionalString(record, "ctaLabel", `${relPath}.hero`)
  if (ctaLabel !== undefined) hero.ctaLabel = ctaLabel
  assertAllowedKeys(record, ["title", "subtitle", "image", "ctaUrl", "ctaLabel"], `${relPath}.hero`)
  return hero
}

/** Контент главной: единственный JSON-файл. Пустые блоки допустимы, hero — опционален. */
export function validateHomeContent(data: unknown, relPath: string): HomeContent {
  const record = asRecord(data, relPath)
  assertAllowedKeys(record, ["hero", "blocks"], relPath)
  if (!("blocks" in record)) {
    throw new ContentFileError(`${relPath}: обязательное поле "blocks" отсутствует (можно пустым массивом)`)
  }
  const rawBlocks = record.blocks
  if (!Array.isArray(rawBlocks)) {
    throw new ContentFileError(`${relPath}: поле "blocks" должно быть массивом`)
  }
  const blocks: HomeContent["blocks"] = rawBlocks.map((block, index) => {
    const where = `${relPath}.blocks[${index}]`
    const blockRecord = asRecord(block, where)
    assertAllowedKeys(blockRecord, ["type", "heading", "text"], where)
    if (blockRecord.type !== "text") {
      throw new ContentFileError(`${where}: "type" должен быть "text" (другие блоки не поддерживаются)`)
    }
    const heading = optionalString(blockRecord, "heading", where)
    const text = requiredString(blockRecord, "text", where)
    return { type: "text", ...(heading !== undefined ? { heading } : {}), text }
  })
  const home: HomeContent = { blocks }
  if ("hero" in record) home.hero = parseHero(record.hero, relPath)
  return home
}

// ── Параметры list-методов ───────────────────────────────────────────────────

export interface ListParamsInput {
  limit?: number
  offset?: number
}

/** Нормализация пагинации: некорректные значения заменяются значениями по умолчанию. */
export function normalizeListParams(params?: ListParamsInput): { limit: number; offset: number } {
  const limitRaw = params?.limit
  const offsetRaw = params?.offset
  const limit =
    typeof limitRaw === "number" && Number.isInteger(limitRaw) && limitRaw >= 1
      ? Math.min(limitRaw, MAX_LIST_LIMIT)
      : DEFAULT_LIST_LIMIT
  const offset =
    typeof offsetRaw === "number" && Number.isInteger(offsetRaw) && offsetRaw >= 0 ? offsetRaw : 0
  return { limit, offset }
}
