import { model } from "@medusajs/framework/utils"

/**
 * Статус публикации контента (решение №47: простой статус, без версий
 * черновика). Черновики исключаются из публичного Store API (7.5) серверно.
 */
export const ContentPublicationStatuses = ["draft", "published"] as const

export type ContentPublicationStatus = (typeof ContentPublicationStatuses)[number]

/**
 * Информационная страница витрины (решение №47, этап 7.4).
 *
 * Соответствие DTO: `ContentPage` (storefront/shared/types/content.ts) —
 * slug, title, body (Markdown), seo, publishedAt (первая публикация),
 * updatedAt (системное). Публикация: первый publish фиксирует published_at
 * (дальше не меняется; редактирование опубликованного применяется сразу
 * и меняет только updated_at — продуктовое решение этапа 7.4).
 */
const ContentPage = model
  .define("content_page", {
    id: model.id().primaryKey(),
    /** Уникальный slug kebab-case; адрес страницы витрины строится из него. */
    slug: model.text(),
    title: model.text(),
    /** Тело страницы в Markdown. Сырой HTML валидацией отвергается. */
    body: model.text(),
    form_slugs: model.json().nullable(),
    status: model.enum([...ContentPublicationStatuses] as string[]).default("draft"),
    /**
     * Время первой публикации; не сбрасывается снятием с публикации.
     */
    published_at: model.dateTime().nullable(),
    /**
     * Шаблон отображения (этап 7.9, решение №48): стабильный
     * идентификатор из реестра page-templates.ts. Строка, НЕ DB enum —
     * регистрация нового шаблона не требует миграции. Удаленный из
     * реестра идентификатор в БД сохраняется (не перезаписывается) —
     * витрина использует default как fallback.
     */
    template: model.text().default("default"),
    /**
     * SEO-контракт (типизированный JSON, формат выровнен с будущим
     * `metadata.seo` этапа 8): { metaTitle?, metaDescription?, h1?,
     * canonicalUrl?, robotsIndex?, robotsFollow?, ogFileId? }.
     */
    seo: model.json().nullable(),
  })
  .indexes([
    { on: ["slug"], unique: true, name: "content_page_slug_unique" },
    { on: ["status", "published_at"], name: "content_page_published_idx" },
  ])

export default ContentPage
