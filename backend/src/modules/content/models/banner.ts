import { model } from "@medusajs/framework/utils"

/**
 * Слоты размещения баннеров — закрытый перечень витрины (этапы 9–10);
 * расширение — правка enum + миграция (без универсальности).
 */
export const BannerPlacements = ["home-top"] as const

export type BannerPlacement = (typeof BannerPlacements)[number]

/**
 * Баннер витрины (решение №47, этап 7.4).
 *
 * Соответствие DTO: `Banner` — slug, title?, image (обязательная: файл
 * File Module + alt), mobileImage? (второе изображение + alt), text?,
 * linkUrl?, linkLabel?, placement, sortOrder, activeFrom/activeTo
 * (включительно, UTC), активность.
 *
 * Публичная выборка (7.5) — серверное окно
 * `is_active && starts_at <= now <= ends_at` (null — не ограничивает).
 * Окно валидируется при записи: starts_at <= ends_at.
 * Баннер не привязан к конкретному дизайну витрины.
 */
const Banner = model
  .define("banner", {
    id: model.id().primaryKey(),
    slug: model.text(),
    /** Название в админке/подпись баннера (необязательно). */
    title: model.text().nullable(),
    /** Desktop-изображение: id файла File Module + обязательный alt. */
    image_file_id: model.text(),
    image_alt: model.text(),
    /** Mobile-изображение (опциональное, с собственным alt). */
    mobile_image_file_id: model.text().nullable(),
    mobile_image_alt: model.text().nullable(),
    /** Текст поверх баннера (опционально). */
    text: model.text().nullable(),
    link_url: model.text().nullable(),
    link_label: model.text().nullable(),
    placement: model.enum([...BannerPlacements] as string[]).default("home-top"),
    /** Порядок внутри слота (по возрастанию). */
    sort_order: model.number().default(0),
    /** Начало показа (UTC, включительно); null — не ограничено. */
    starts_at: model.dateTime().nullable(),
    /** Окончание показа (UTC, включительно); null — не ограничено. */
    ends_at: model.dateTime().nullable(),
    is_active: model.boolean().default(true),
  })
  .indexes([
    { on: ["slug"], unique: true, name: "banner_slug_unique" },
    { on: ["placement", "sort_order"], name: "banner_placement_order_idx" },
  ])

export default Banner
