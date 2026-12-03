import { syncEntityUrls } from "../../utils/url-redirects"
import {
  createProductsWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows"
import { MedusaError } from "@medusajs/framework/utils"

import { assertFilesExist } from "../../api/admin/content/utils"
import {
  seoOgFileId,
  seoValidationErrorMessage,
} from "../../api/middlewares/seo-metadata"

/**
 * Серверная валидация `metadata.seo` товаров на ВСЕХ путях записи —
 * этап 8.7.2 (решение №53, п. 4 в docs/PROGRESS.md); закрывает находку
 * №5 аудита 8.7.1 (docs/catalog-import-export.md §1.6): CSV-импорт
 * записывает `Product Metadata` в `batchProductsWorkflow` мимо HTTP
 * middleware 8.2 (seo-metadata.ts покрывает только маршруты Admin API).
 *
 * Точка расширения — ШТАТНЫЕ workflow hooks `productsCreated`/
 * `productsUpdated` (реестр customization.md §2.8.1). Контракт по
 * исходникам core-flows 2.23: hook — псевдо-шаг в конце
 * `createProductsWorkflow`/`updateProductsWorkflow` (после записи
 * сущностей и `emitEventStep`), выполняется во всех входах этих
 * workflow: POST /admin/products, POST /admin/products/:id,
 * POST /admin/products/batch, CSV-импорт обоих конвейеров (шаги
 * `processImportChunksStep`/deprecated `processProductCsvStep` идут
 * через batchProductsWorkflow → runAsStep этих workflow) и прямые
 * запуски. НЕ покрываются: прямые вызовы product-модуля мимо workflow
 * (в коде Starter Kit их нет) и варианты (SEO-контракта вариантов нет —
 * решение №49 п. 4).
 *
 * Исключение в обработчике фейлит транзакцию workflow и запускает
 * компенсации уже выполненных шагов: `createProductsStep` компенсация
 * удаляет созданные товары, `updateProductsStep` — восстанавливает
 * прежнее состояние (подтверждено исходниками шагов и живой пробой
 * 8.7.2: после ошибки hook некорректные данные в БД НЕ остаются).
 * Это post-write валидация с доказанной компенсацией, а не
 * предварительная: события успевают опубликоваться (поисковый индекс
 * сходится к итоговому состоянию через модельные события удаления).
 *
 * Валидация переиспользует контракт 8.2 без второй схемы:
 * `seoValidationErrorMessage` (commerceSeoSchema 8.2 внутри) для
 * хранимого `metadata.seo` + `assertFilesExist` для `ogFileId`.
 * HTTP middleware 8.2 сохраняется: клиент получает понятный 400 ДО
 * запуска workflow; этот hook — серверный контур для не-HTTP путей.
 * Сторонние ключи metadata и `seo: ""`/null не блокируются
 * (семантика 8.2 сохранена).
 */

interface ProductLike {
  id?: string
  title?: string
  metadata?: unknown
}

/**
 * Чистая функция валидации SEO-метаданных набора товаров: сообщение
 * ошибки или null + валидные ogFileId для существования в File Module.
 * Unit-тестируется без Medusa.
 */
export function productsSeoValidation(
  products: unknown
): { errorMessage: string | null; ogFileIds: string[] } {
  const list = Array.isArray(products) ? (products as ProductLike[]) : []
  const ogFileIds: string[] = []
  for (const product of list) {
    if (product == null || typeof product !== "object") {
      continue
    }
    const error = seoValidationErrorMessage(product.metadata)
    if (error !== null) {
      const label =
        typeof product.title === "string" && product.title.length > 0
          ? product.title
          : (product.id ?? "без id")
      return { errorMessage: `Товар «${label}»: ${error}`, ogFileIds }
    }
    const ogFileId = seoOgFileId(product.metadata)
    if (ogFileId !== undefined) {
      ogFileIds.push(ogFileId)
    }
  }
  return { errorMessage: null, ogFileIds }
}

async function assertProductsSeo(
  products: unknown,
  container: { resolve<T>(key: string): T }
): Promise<void> {
  const { errorMessage, ogFileIds } = productsSeoValidation(products)
  if (errorMessage !== null) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, errorMessage)
  }
  if (ogFileIds.length > 0) {
    await assertFilesExist(container, ogFileIds, "metadata.seo")
  }
}

// Регистрация обработчиков — побочный эффект импорта файла загрузчиком
// src/workflows (customization.md §2.8). Оба hook выполняются в
// транзакции соответствующего workflow; throw откатывает запись
// (доказано живой пробой 8.7.2: см. docs/catalog-import-export.md §5.1).
createProductsWorkflow.hooks.productsCreated(
  async ({ products }, { container }) => {
    await assertProductsSeo(products, container)
    await syncEntityUrls(container, "product", products)
  }
)

updateProductsWorkflow.hooks.productsUpdated(
  async ({ products }, { container }) => {
    await assertProductsSeo(products, container)
    await syncEntityUrls(container, "product", products)
  }
)
