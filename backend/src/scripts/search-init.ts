import type { ExecArgs } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { MeilisearchClient } from "../modules/search-meilisearch/providers/meilisearch/client"

/**
 * Инициализация поиска (make search-init, вызывается также при make init).
 *
 * Идемпотентно:
 *  1. Применяет план миграций поисковых индексов (создает отсутствующие
 *     физические индексы и применяет настройки; на актуальном состоянии —
 *     пустой план без действий).
 *  2. Заполняет пустые индексы (первоначальная индексация).
 *  3. Проверяет, что поисковый API отвечает.
 *
 * Повторный запуск не создает дубликатов и не перестраивает готовые индексы.
 */
export default async function searchInit({ container }: ExecArgs) {
  const logger = container.resolve("logger")
  const searchService = container.resolve(Modules.SEARCH)

  logger.info("Применение плана миграций поисковых индексов...")
  const plan = await searchService.createIndexMigrationPlan()
  if (plan.length) {
    for (const action of plan) {
      logger.info(
        `План: ${action.action} → ${action.index}` +
          ("physical_name" in action ? ` (${String(action.physical_name)})` : "")
      )
    }
    await searchService.executeIndexMigrationPlan(plan)
    logger.info("Миграции поисковых индексов применены")
  } else {
    logger.info("Поисковые индексы актуальны — миграции не требуются")
  }

  const indexes = await searchService.listIndexes()
  const client = new MeilisearchClient({
    host: process.env.MEILISEARCH_HOST || "http://meilisearch:7700",
    masterKey: process.env.MEILISEARCH_MASTER_KEY,
  })

  const healthy = await client.health().catch(() => false)
  if (!healthy) {
    logger.error("Meilisearch недоступен")
    process.exitCode = 1
    return
  }

  // A ready index may legitimately contain zero products. Only initialize a
  // pending/error index; in_place cannot create its first active version.
  for (const index of indexes) {
    if (index.status === "ready") {
      logger.info(`Индекс «${index.name}» готов — пропускаю`)
      continue
    }
    logger.info(`Первоначальная индексация «${index.name}»...`)
    const result = await searchService.reindex({ index: index.name, strategy: "swap" })
    logger.info(`Индексация завершена: job=${result.job_id}, индексы=[${result.indexes.join(", ")}]`)
  }

  // Проверка поискового API.
  const probe = await searchService.search({
    entity: "products",
    filters: {},
    pagination: { take: 1, skip: 0 },
    search_options: { count: "exact" },
  })
  logger.info(
    `Проверка поиска: count=${probe.metadata.count ?? "n/a"} — OK (пустой каталог допустим)`
  )
  logger.info("Инициализация поиска завершена")
}
