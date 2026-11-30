import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework/subscribers"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  contentCacheInvalidationPatterns,
  CONTENT_CACHE_PREFIX,
} from "../api/store/content/cache"

/**
 * Журнал событий Content Module и инвалидация кеша публичных Store-маршрутов
 * (этапы 7.4/7.8).
 *
 * Фактические имена событий моделей модуля подтверждены живой пробой по
 * образцу catalog-attributes (модуль "content", объекты kebab-case, payload
 * несет минимум данных): content.<объект>.<created|updated|deleted>.
 *
 * Инвалидация (7.8) — штатный Cache Module: событие изменения контента
 * удаляет ключи кеша публичных DTO затронутого объекта (см. карту
 * contentCacheInvalidationPatterns). Delivery события асинхронна (Event Bus
 * Redis): мгновенной согласованности нет — окно устаревания ограничено
 * TTL записи (CONTENT_CACHE_TTL_SECONDS); модель согласованности — в
 * docs/content.md.
 *
 * Логирование событий не раскрывает содержимое материалов и секреты:
 * payload событий — только идентификаторы ({id}).
 */

const CONTENT_OBJECTS = [
  "content-page",
  "content-news",
  "news-category",
  "banner",
  "content-home",
  "navigation-item",
  "site-settings",
] as const

const CONTENT_EVENTS = CONTENT_OBJECTS.flatMap((object) =>
  (["created", "updated", "deleted"] as const).map((action) => `content.${object}.${action}`)
)

/** Ключи кеша, которые не покрывает точечная карта (защита от рассинхрона). */
const FALLBACK_PATTERNS = [`${CONTENT_CACHE_PREFIX}:*`]

function invalidationPatterns(eventName: string): readonly string[] {
  const object = eventName.split(".")[1]
  const mapped = object !== undefined ? contentCacheInvalidationPatterns[object] : undefined
  return mapped ?? FALLBACK_PATTERNS
}

export default async function contentEvents({
  event,
  container,
}: SubscriberArgs<Record<string, unknown>>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  logger.info(`[content] ${event.name}: ${JSON.stringify(event.data)}`)

  const patterns = invalidationPatterns(event.name)
  if (patterns.length === 0) {
    return
  }

  let cache: { invalidate(key: string): Promise<void> }
  try {
    cache = container.resolve<{ invalidate(key: string): Promise<void> }>(Modules.CACHE)
  } catch (error) {
    logger.warn(
      `[content] Cache Module недоступен — кеш публичного контента не инвалидирован (${event.name}): ${
        error instanceof Error ? error.message : String(error)
      }`
    )
    return
  }

  try {
    await Promise.all(patterns.map((pattern) => cache.invalidate(pattern)))
  } catch (error) {
    // Инвалидация — не критичная операция: TTL записи сам завершит окно
    // устаревания. Ошибка не прерывает обработку события.
    logger.warn(
      `[content] ошибка инвалидации кеша (${event.name}): ${
        error instanceof Error ? error.message : String(error)
      }`
    )
  }
}

export const config: SubscriberConfig = {
  event: CONTENT_EVENTS,
  context: { subscriberId: "content-events" },
}
