import { model } from "@medusajs/framework/utils"

/**
 * Расположения меню навигации сайта (решение №47, этап 7.4).
 */
export const NavigationLocations = ["header", "footer"] as const

export type NavigationLocation = (typeof NavigationLocations)[number]

/**
 * Пункт навигации сайта — меню шапки или подвала (решение №47, этап 7.4).
 *
 * Минимальная модель: один уровень вложенности (parent_id → только у
 * пункта верхнего уровня; циклы невозможны конструктивно, проверяется
 * сервисом), родитель обязан принадлежать тому же меню. Внутренняя или
 * внешняя ссылка выводится из URL (http(s):// — внешняя, /… — внутренняя).
 * Порядок — детерминированный: (sort_order, id).
 *
 * Соответствие DTO: `SiteNavigation`/`NavItem` (добавлены на этапе 7.4).
 */
const NavigationItem = model
  .define("navigation_item", {
    id: model.id().primaryKey(),
    location: model.enum([...NavigationLocations] as string[]),
    label: model.text(),
    url: model.text(),
    sort_order: model.number().default(0),
    is_visible: model.boolean().default(true),
    /** Родительский пункт того же меню; только один уровень вложенности. */
    parent_id: model.text().nullable(),
  })
  .indexes([
    { on: ["location", "sort_order"], name: "navigation_item_location_order_idx" },
    { on: ["parent_id"], name: "navigation_item_parent_idx" },
  ])

export default NavigationItem
