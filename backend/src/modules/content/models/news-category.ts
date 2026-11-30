import { model } from "@medusajs/framework/utils"

/**
 * Категория (рубрика) новостей (решение №47, этап 7.4).
 *
 * Соответствие DTO: `NewsCategory` — slug, title (+ описание и порядок —
 * расширение модуля). Видимость: скрытая категория не выводится в публичном
 * рубрикаторе; её новости остаются опубликованными и доступными по прямой
 * ссылке (продуктовое решение этапа 7.4) — публичный API не раскрывает
 * внутренние данные скрытой категории.
 *
 * Удаление непустой категории запрещено сервисом (черновики тоже считаются).
 */
const NewsCategory = model
  .define("news_category", {
    id: model.id().primaryKey(),
    slug: model.text(),
    title: model.text(),
    description: model.text().nullable(),
    /** Детерминированная сортировка рубрикатора (по возрастанию). */
    rank: model.number().default(0),
    /** Видимость в публичном рубрикаторе. */
    is_visible: model.boolean().default(true),
  })
  .indexes([{ on: ["slug"], unique: true, name: "news_category_slug_unique" }])

export default NewsCategory
