import { model } from "@medusajs/framework/utils"

/**
 * Контент главной страницы — singleton (решение №47, этап 7.4).
 *
 * Единственность на уровне БД: сервис всегда использует фиксированный
 * первичный ключ CONTENT_HOME_ID ("home") — вторая строка невозможна
 * (primary key), upsert идемпотентен.
 *
 * hero (типизированный JSON): { title?, subtitle?, imageFileId?,
 * imageAlt?, ctaUrl?, ctaLabel? }.
 * blocks (типизированный JSON-массив): закрытый набор блоков
 * { type: "text", heading?, text } | { type: "image", imageFileId,
 * imageAlt, url? } | { type: "link", label, url, note? } — конструктор
 * страниц исключен (№45/№47). Ссылки на категории/коллекции товаров —
 * URL/хэндлы в блоках (без дублирования коммерческих сущностей).
 *
 * Соответствие DTO: `HomeContent` (+`HomeHero`, блоки text/image/link —
 * DTO расширен аддитивно на этапе 7.4). Формат rich text — Markdown.
 */
export const CONTENT_HOME_ID = "home"

const ContentHome = model.define("content_home", {
  id: model.id().primaryKey(),
  hero: model.json().nullable(),
  blocks: model.json().nullable(),
})

export default ContentHome
