import { model } from "@medusajs/framework/utils"

/**
 * Глобальные настройки сайта — singleton (решение №47, этап 7.4).
 *
 * Единственность на уровне БД: фиксированный первичный ключ
 * SITE_SETTINGS_ID ("site-settings"). Хранятся ТОЛЬКО презентационные
 * публичные поля; коммерческие настройки остаются в штатном Store Module
 * Medusa (отображаемое имя магазина витрина получает из Store Module —
 * дублирования нет), секреты/пароли/платежные настройки здесь не хранятся
 * (проверяется валидацией).
 *
 * contacts (JSON): { phone?, email?, address? }.
 * socials (JSON): массив { platform, url } (или пустой).
 * legal (JSON): презентационные реквизиты { legalName?, legalAddress?, inn?,
 * note? } — демонстрационные шаблоны, не юридический документ.
 * seo (JSON): глобальные SEO-шаблоны { metaTitleTemplate?, metaDescription?,
 * ogFileId? } — наследуются страницами/новостями при отсутствии
 * индивидуальных SEO-полей (этапы 9–10).
 */
export const SITE_SETTINGS_ID = "site-settings"

const SiteSettings = model
  .define("site_settings", {
    id: model.id().primaryKey(),
    logo_file_id: model.text().nullable(),
    logo_alt: model.text().nullable(),
    favicon_file_id: model.text().nullable(),
    /** Пара к favicon_file_id (как logo_alt к logo_file_id); дефект 7.5 — колонка добавлена 7.7. */
    favicon_alt: model.text().nullable(),
    contacts: model.json().nullable(),
    hours: model.text().nullable(),
    socials: model.json().nullable(),
    legal: model.json().nullable(),
    seo: model.json().nullable(),
  })

export default SiteSettings
