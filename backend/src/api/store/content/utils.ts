import { Modules } from "@medusajs/framework/utils"
import { CONTENT_MODULE, type ContentModuleService } from "../../../modules/content"
import { isSafeUrl } from "../../../modules/content/utils/validation"
import type {
  StoreBanner,
  StoreCommerceSeo,
  StoreContentMedia,
  StoreContentPage,
  StoreContentSeo,
  StoreHomeBlock,
  StoreHomeContent,
  StoreHomeHero,
  StoreNavItem,
  StoreNewsArticle,
  StoreSiteSettings,
} from "../../../types/content-api"

/**
 * Публичная DTO-проекция Store API контента (этап 7.5).
 *
 * Никаких необработанных записей моделей: ответы собираются явно
 * разрешенными полями контракта витрины (storefront/shared/types/content.ts,
 * camelCase). Медиа: file_id File Module резолвится в публичный URL
 * при чтении; файл, удаленный из File Module, не ломает ответ — медиа
 * опускается (баннер без изображения/блок image пропускаются целиком).
 * Внутренние id файлов наружу не отдаются.
 */

type Row = Record<string, unknown>
type ContentService = InstanceType<typeof ContentModuleService>

interface FileModuleLike {
  retrieveFile(id: string): Promise<{ id: string; url: string }>
}

export function resolveContentService(
  scope: { resolve<T>(key: string): T }
): ContentService {
  return scope.resolve<ContentService>(CONTENT_MODULE)
}

export function resolveFileModule(scope: { resolve<T>(key: string): T }): FileModuleLike {
  return scope.resolve<FileModuleLike>(Modules.FILE)
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

function iso(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString()
  }
  return typeof value === "string" ? value : new Date(0).toISOString()
}

/** Медиа: id файла File Module + alt → { url, alt }; null при отсутствии файла. */
export async function resolveMedia(
  fileModule: FileModuleLike,
  fileId: unknown,
  alt: unknown
): Promise<StoreContentMedia | null> {
  const id = text(fileId)
  const altText = text(alt)
  if (id === undefined || altText === undefined) {
    return null
  }
  try {
    const file = await fileModule.retrieveFile(id)
    return { url: file.url, alt: altText }
  } catch {
    return null
  }
}

function assign<T extends Row, K extends string, V>(
  target: T,
  key: K,
  value: V | undefined
): void {
  if (value !== undefined) {
    ;(target as Record<K, V>)[key] = value
  }
}

/** SEO-JSON модели → публичный DTO (ogFileId резолвится в ogImage URL). */
export async function projectSeo(
  fileModule: FileModuleLike,
  seo: unknown
): Promise<StoreContentSeo | undefined> {
  if (seo == null || typeof seo !== "object") {
    return undefined
  }
  const source = seo as Row
  const result: StoreContentSeo = {}
  assign(result, "metaTitle", text(source.metaTitle))
  assign(result, "metaDescription", text(source.metaDescription))
  assign(result, "h1", text(source.h1))
  assign(result, "canonicalUrl", text(source.canonicalUrl))
  if (typeof source.robotsIndex === "boolean") {
    result.robotsIndex = source.robotsIndex
  }
  if (typeof source.robotsFollow === "boolean") {
    result.robotsFollow = source.robotsFollow
  }
  const ogImage = await resolveMedia(fileModule, source.ogFileId, source.ogFileAlt)
  if (ogImage !== null) {
    result.ogImage = ogImage
  }
  return Object.keys(result).length > 0 ? result : undefined
}

/**
 * Публичная проекция `metadata.seo` коммерческой сущности — этап 8.4.
 *
 * Allowlist: наружу проходят только перечисленные поля контракта
 * StoreCommerceSeo; весь остальной metadata (служебные/сторонние ключи)
 * не раскрывается. Legacy-данные (произвольные формы `seo`, записанные до
 * серверной валидации 8.2) обрабатываются безопасно: некорректные значения
 * полей вырезаются (robotsIndex строкой, небезопасный canonicalUrl, битые
 * медиа-пары), неизвестные поля игнорируются, `seo` не-объект (строка/
 * массив/null) трактуется как отсутствие SEO — публичный API не падает и
 * базу не меняет.
 *
 * `seoTextPosition` материализуется при наличии seoText: "before" | "after"
 * (отсутствие значения означает "after"). Явный `robotsIndex/robotsFollow:
 * false` передается как есть (false ≠ отсутствие — наследование глобального
 * правила решает витрина по strict-типизации DTO).
 */
export async function projectCommerceSeo(
  fileModule: FileModuleLike,
  metadata: unknown
): Promise<StoreCommerceSeo | null> {
  const seo = commerceSeoRecord(metadata)
  if (seo === null) {
    return null
  }
  const result: StoreCommerceSeo = {}
  assign(result, "metaTitle", text(seo.metaTitle))
  assign(result, "metaDescription", text(seo.metaDescription))
  assign(result, "h1", text(seo.h1))
  const canonicalUrl = text(seo.canonicalUrl)
  // Защита в глубину: canonicalUrl, не прошедший серверный allowlist URL
  // (legacy до 8.2), из выдачи вырезается — как в конвейере 7.5/7.6.
  assign(result, "canonicalUrl", canonicalUrl !== undefined && isSafeUrl(canonicalUrl) ? canonicalUrl : undefined)
  if (typeof seo.robotsIndex === "boolean") {
    result.robotsIndex = seo.robotsIndex
  }
  if (typeof seo.robotsFollow === "boolean") {
    result.robotsFollow = seo.robotsFollow
  }
  const ogImage = await resolveMedia(fileModule, seo.ogFileId, seo.ogFileAlt)
  if (ogImage !== null) {
    result.ogImage = ogImage
  }
  const seoText = text(seo.seoText)
  if (seoText !== undefined) {
    result.seoText = seoText
    result.seoTextPosition = seo.seoTextPosition === "before" ? "before" : "after"
  }
  return Object.keys(result).length > 0 ? result : null
}

/** Ключ seo внутри metadata: только JSON-объект; прочие формы — отсутствие SEO. */
function commerceSeoRecord(metadata: unknown): Row | null {
  if (metadata == null || typeof metadata !== "object" || Array.isArray(metadata)) {
    return null
  }
  const seo = (metadata as Row).seo
  if (seo == null || typeof seo !== "object" || Array.isArray(seo)) {
    return null
  }
  return seo as Row
}

export async function projectPage(
  fileModule: FileModuleLike,
  row: Row
): Promise<StoreContentPage> {
  const page: StoreContentPage = {
    slug: String(row.slug),
    title: String(row.title),
    body: String(row.body),
    // Значение из БД передается как есть (включая удаленный из реестра
    // шаблон): original id не перезаписывается, fallback — на витрине (этап 10).
    template: text(row.template) ?? "default",
    publishedAt: iso(row.published_at),
    updatedAt: iso(row.updated_at),
  }
  if (Array.isArray(row.form_slugs) && row.form_slugs.length) page.formSlugs = row.form_slugs.filter((v): v is string => typeof v === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v))
  const seo = await projectSeo(fileModule, row.seo)
  assign(page, "seo", seo)
  return page
}

export async function projectNews(
  fileModule: FileModuleLike,
  row: Row,
  category: { slug: string; title: string } | null
): Promise<StoreNewsArticle> {
  const news: StoreNewsArticle = {
    slug: String(row.slug),
    title: String(row.title),
    body: String(row.body),
    publishedAt: iso(row.published_at),
    updatedAt: iso(row.updated_at),
  }
  if (Array.isArray(row.form_slugs) && row.form_slugs.length) news.formSlugs = row.form_slugs.filter((v): v is string => typeof v === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v))
  assign(news, "excerpt", text(row.excerpt))
  const cover = await resolveMedia(fileModule, row.cover_file_id, row.cover_alt)
  if (cover !== null) {
    news.cover = cover
  }
  // Скрытая (is_visible=false) и отсутствующая рубрика не раскрывается:
  // новости остаются доступными, но без данных категории.
  if (category !== null) {
    news.category = { slug: category.slug, title: category.title }
  }
  const seo = await projectSeo(fileModule, row.seo)
  assign(news, "seo", seo)
  return news
}

export async function projectBanner(
  fileModule: FileModuleLike,
  row: Row
): Promise<StoreBanner | null> {
  const image = await resolveMedia(fileModule, row.image_file_id, row.image_alt)
  if (image === null) {
    // Баннер без доступного изображения не показывается (DTO требует image).
    return null
  }
  const banner: StoreBanner = {
    slug: String(row.slug),
    image,
    placement: String(row.placement),
  }
  assign(banner, "title", text(row.title))
  const mobileImage = await resolveMedia(fileModule, row.mobile_image_file_id, row.mobile_image_alt)
  if (mobileImage !== null) {
    banner.mobileImage = mobileImage
  }
  assign(banner, "text", text(row.text))
  assign(banner, "linkUrl", text(row.link_url))
  assign(banner, "linkLabel", text(row.link_label))
  if (typeof row.sort_order === "number") {
    banner.sortOrder = row.sort_order
  }
  assign(banner, "activeFrom", row.starts_at == null ? undefined : iso(row.starts_at))
  assign(banner, "activeTo", row.ends_at == null ? undefined : iso(row.ends_at))
  return banner
}

export async function projectHome(
  fileModule: FileModuleLike,
  row: Row
): Promise<StoreHomeContent> {
  const result: StoreHomeContent = { blocks: [] }

  if (row.hero != null && typeof row.hero === "object") {
    const heroSource = row.hero as Row
    const hero: StoreHomeHero = {}
    assign(hero, "title", text(heroSource.title))
    assign(hero, "subtitle", text(heroSource.subtitle))
    const image = await resolveMedia(fileModule, heroSource.imageFileId, heroSource.imageAlt)
    if (image !== null) {
      hero.image = image
    }
    assign(hero, "ctaUrl", text(heroSource.ctaUrl))
    assign(hero, "ctaLabel", text(heroSource.ctaLabel))
    if (Object.keys(hero).length > 0) {
      result.hero = hero
    }
  }

  if (Array.isArray(row.blocks)) {
    for (const source of row.blocks as Row[]) {
      if (source == null || typeof source !== "object") {
        continue
      }
      if (source.type === "text") {
        const block: { type: "text"; heading?: string; text: string } = {
          type: "text",
          text: String(source.text),
        }
        assign(block, "heading", text(source.heading))
        result.blocks.push(block)
      } else if (source.type === "image") {
        const image = await resolveMedia(fileModule, source.imageFileId, source.imageAlt)
        if (image === null) {
          continue
        }
        const block: { type: "image"; image: StoreContentMedia; url?: string; caption?: string } = {
          type: "image",
          image,
        }
        assign(block, "url", text(source.url))
        assign(block, "caption", text(source.caption))
        result.blocks.push(block)
      } else if (source.type === "link") {
        const block: { type: "link"; label: string; url: string; note?: string } = {
          type: "link",
          label: String(source.label),
          url: String(source.url),
        }
        assign(block, "note", text(source.note))
        result.blocks.push(block)
      }
    }
  }

  return result
}

export function projectNavigationTree(
  nodes: Row[]
): StoreNavItem[] {
  return nodes.map((node) => {
    const item: StoreNavItem = {
      label: String(node.label),
      url: String(node.url),
    }
    const children = node.children
    if (Array.isArray(children) && children.length > 0) {
      item.children = projectNavigationTree(children as Row[])
    }
    return item
  })
}

export async function projectSiteSettings(
  fileModule: FileModuleLike,
  row: Row
): Promise<StoreSiteSettings> {
  const settings: StoreSiteSettings = {}
  const logo = await resolveMedia(fileModule, row.logo_file_id, row.logo_alt)
  if (logo !== null) {
    settings.logo = logo
  }
  const favicon = await resolveMedia(fileModule, row.favicon_file_id, row.favicon_alt)
  if (favicon !== null) {
    settings.favicon = favicon
  }
  if (row.contacts != null && typeof row.contacts === "object") {
    const source = row.contacts as Row
    const contacts: { phone?: string; email?: string; address?: string } = {}
    assign(contacts, "phone", text(source.phone))
    assign(contacts, "email", text(source.email))
    assign(contacts, "address", text(source.address))
    if (Object.keys(contacts).length > 0) {
      settings.contacts = contacts
    }
  }
  assign(settings, "hours", text(row.hours))
  if (Array.isArray(row.socials)) {
    settings.socials = (row.socials as Row[])
      .map((social) => ({
        platform: String(social.platform),
        url: String(social.url),
      }))
      .filter((social) => social.platform.length > 0 && social.url.length > 0)
  }
  if (row.legal != null && typeof row.legal === "object") {
    const source = row.legal as Row
    const legal: {
      legalName?: string
      legalAddress?: string
      inn?: string
      note?: string
    } = {}
    assign(legal, "legalName", text(source.legalName))
    assign(legal, "legalAddress", text(source.legalAddress))
    assign(legal, "inn", text(source.inn))
    assign(legal, "note", text(source.note))
    if (Object.keys(legal).length > 0) {
      settings.legal = legal
    }
  }
  if (row.seo != null && typeof row.seo === "object") {
    const source = row.seo as Row
    const seo: {
      metaTitleTemplate?: string
      metaDescription?: string
      ogImage?: StoreContentMedia
    } = {}
    assign(seo, "metaTitleTemplate", text(source.metaTitleTemplate))
    assign(seo, "metaDescription", text(source.metaDescription))
    const ogImage = await resolveMedia(fileModule, source.ogFileId, source.ogFileAlt)
    if (ogImage !== null) {
      seo.ogImage = ogImage
    }
    if (Object.keys(seo).length > 0) {
      settings.seo = seo
    }
  }
  return settings
}

/** Сортировки публичных списков — детерминированные, как в контракте 7.2. */
export function byPublishedAtDescSlugAsc(a: Row, b: Row): number {
  return (
    new Date(b.published_at as string).getTime() -
      new Date(a.published_at as string).getTime() ||
    String(a.slug).localeCompare(String(b.slug))
  )
}
