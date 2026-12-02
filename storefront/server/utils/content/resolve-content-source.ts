/**
 * Выбор источника информационного контента (этап 7.8): `CONTENT_SOURCE=local|medusa`
 * через приватный `runtimeConfig.contentSource` Nuxt (значение — корневой `.env`
 * → compose `NUXT_CONTENT_SOURCE`).
 *
 * - `local` — Markdown/JSON в репозитории витрины (7.2): работает без Medusa
 *   и БД, демо-контент «из коробки»; адресат по умолчанию.
 * - `medusa` — Store API Content Module (7.4–7.5): рекомендуемый источник
 *   готового магазина (контент редактируется в Medusa Admin, кеш и
 *   инвалидация — штатный Cache Module).
 *
 * Недопустимое значение — понятная ошибка конфигурации (fail-fast и на
 * этапе init в `validate-env.mjs`, и при первом использовании источника):
 * ошибки конфигурации не маскируются. Автоматического fallback с Medusa на
 * демонстрационный локальный контент при сбоях НЕТ — production не должен
 * молча показывать демо-материалы вместо реальных.
 *
 * Server-only. Инфраструктура для composables этапа 9 (`useContent()`):
 * они получают источник через `getContentSource()`.
 */

import { createLocalContentSource } from "./local-content-source"
import { createMedusaContentSource } from "./medusa-content-source"
import { ContentSourceError, type ContentSource } from "./content-source"

export type ContentSourceKind = "local" | "medusa"

export const CONTENT_SOURCE_KINDS: readonly ContentSourceKind[] = ["local", "medusa"]

export interface ContentSourceConfig {
  /** Per-request cancellation: never attached to the process-cached source. */
  signal?: AbortSignal
  /** Значение CONTENT_SOURCE; пустое — `local` (по умолчанию). */
  contentSource?: string
  /** Внутренний адрес Medusa (server-only, `runtimeConfig.medusaUrl`). */
  medusaUrl?: string
  /** Publishable API key Store API. */
  publishableKey?: string
  /** Таймаут запросов к Medusa (мс). */
  timeoutMs?: number
}

function assertKind(value: string): ContentSourceKind {
  const kind = value.trim().toLowerCase()
  if ((CONTENT_SOURCE_KINDS as readonly string[]).includes(kind)) {
    return kind as ContentSourceKind
  }
  throw new ContentSourceError(
    "configuration",
    `CONTENT_SOURCE должен быть "local" или "medusa", получено: "${value}". Исправьте значение в корневом .env и перезапустите витрину.`
  )
}

/**
 * Чистая фабрика источника по конфигурации (инъекция — для тестов).
 * Создание источника не выполняет сетевых запросов.
 */
export function createContentSource(config: ContentSourceConfig): ContentSource {
  const kind = assertKind(config.contentSource ?? "local")

  if (kind === "local") {
    return createLocalContentSource()
  }

  if (config.publishableKey === undefined || config.publishableKey === "") {
    throw new ContentSourceError(
      "configuration",
      "CONTENT_SOURCE=medusa требует publishable API key (MEDUSA_PUBLISHABLE_KEY пуст — выполните make init/seed)."
    )
  }

  return createMedusaContentSource({
    baseUrl: config.medusaUrl ?? "http://localhost:9000",
    publishableKey: config.publishableKey,
    timeoutMs: config.timeoutMs,
    signal: config.signal,
  })
}

/** Кеш инстанса на процесс: конфигурация статична, источник переиспользуется. */
let cachedSource: ContentSource | null = null

/**
 * Источник контента текущего окружения (server-only). В Nitro-контексте
 * читает `runtimeConfig`; вне его (unit-тесты) передайте конфигурацию
 * в `createContentSource` напрямую.
 */
export function getContentSource(request?: { signal?: AbortSignal }): ContentSource {
  if (cachedSource !== null && !request?.signal) {
    return cachedSource
  }

  const config = useRuntimeConfig()
  const source = createContentSource({
    contentSource: config.contentSource as string | undefined,
    medusaUrl: config.medusaUrl as string | undefined,
    publishableKey: config.public.medusaPublishableKey as string | undefined,
    timeoutMs: config.public.medusaTimeoutMs as number | undefined,
    signal: request?.signal,
  })

  if (!request?.signal) cachedSource = source
  return source
}
