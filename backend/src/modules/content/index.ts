import { Module } from "@medusajs/framework/utils"
import ContentModuleService from "./service"

/**
 * Content Module — информационный контент витрины (этап 7.4, решение №47
 * в docs/PROGRESS.md): страницы, новости с рубриками, баннеры, главная,
 * навигация и публичные настройки сайта. Коммерческие данные не
 * дублируются (Medusa — единственный источник каталога/заказов); rich
 * text — Markdown; медиа — штатный File Module (id + alt на моделях).
 *
 * Регистрационное имя контейнера: "content". Имя модуля — snake_case
 * (линтер @medusajs/module-name-snake-case); события моделей:
 * "content.content-page.*", "content.content-news.*",
 * "content.news-category.*", "content.banner.*", "content.content-home.*",
 * "content.navigation-item.*", "content.site-settings.*".
 */
export const CONTENT_MODULE = "content"

export default Module(CONTENT_MODULE, {
  service: ContentModuleService,
})

export { ContentModuleService }
export * from "./models"
export * from "./service"
export * from "./page-templates"
export * from "./utils/validation"
