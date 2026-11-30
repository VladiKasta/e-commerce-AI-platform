import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework/subscribers"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * Журнал событий Content Module (этап 7.4) и точка будущей инвалидации кеша.
 *
 * Фактические имена событий моделей модуля подтверждены живой пробой по
 * образцу catalog-attributes (модуль "content", объекты kebab-case, payload
 * несет минимум данных): content.<объект>.<created|updated|deleted>.
 *
 * Этап 7.5/7.8: подписчик станет штатным механизмом сброса TTL-кеша
 * публичных store-маршрутов (Cache Module) при изменениях контента.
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

export default async function contentEvents({
  event,
  container,
}: SubscriberArgs<Record<string, unknown>>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  logger.info(`[content] ${event.name}: ${JSON.stringify(event.data)}`)
}

export const config: SubscriberConfig = {
  event: CONTENT_EVENTS,
  context: { subscriberId: "content-events" },
}
