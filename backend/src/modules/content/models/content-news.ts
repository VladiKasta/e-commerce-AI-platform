import { model } from "@medusajs/framework/utils"

import { ContentPublicationStatuses } from "./content-page"

/**
 * Новость/статья витрины (решение №47, этап 7.4).
 *
 * Соответствие DTO: `NewsArticle` — slug, title, excerpt?, body (Markdown),
 * cover (файл File Module + alt), category (ссылка category_id),
 * publishedAt (первая публикация), updatedAt (системное), seo.
 *
 * Связь с категорией — id без внешнего ключа (паттерн модуля
 * catalog-attributes): правила удаления непустой категории проверяет сервис,
 * некорректная ссылка не ломает чтение (категория резолвится отдельно).
 */
const ContentNews = model
  .define("content_news", {
    id: model.id().primaryKey(),
    slug: model.text(),
    title: model.text(),
    /** Анонс для списков; витрина может вывести начало body при отсутствии. */
    excerpt: model.text().nullable(),
    /** Тело новости в Markdown. Сырой HTML валидацией отвергается. */
    body: model.text(),
    form_slugs: model.json().nullable(),
    /** Обложка: ссылка на файл штатного File Module (id) + alt. */
    cover_file_id: model.text().nullable(),
    cover_alt: model.text().nullable(),
    /** Рубрика; null — нерубрицированная новость. */
    category_id: model.text().nullable(),
    status: model.enum([...ContentPublicationStatuses] as string[]).default("draft"),
    /** Время первой публикации; не сбрасывается снятием с публикации. */
    published_at: model.dateTime().nullable(),
    /** SEO-контракт — тот же типизированный JSON, что у ContentPage.seo. */
    seo: model.json().nullable(),
  })
  .indexes([
    { on: ["slug"], unique: true, "name": "content_news_slug_unique" },
    { on: ["category_id", "status"], name: "content_news_category_idx" },
    { on: ["status", "published_at"], name: "content_news_published_idx" },
  ])

export default ContentNews
