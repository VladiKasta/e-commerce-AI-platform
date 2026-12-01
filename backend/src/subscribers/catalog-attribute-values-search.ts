import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework/subscribers"
import type { Event, SearchTypes, IProductModuleService, IPricingModuleService, IInventoryService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import {
  CATALOG_ATTRIBUTES_MODULE,
  type CatalogAttributeModuleService,
} from "../modules/catalog-attributes"

/**
 * Мост тонких событий удаления значений характеристик → Search Module.
 *
 * Medusa 2.23 эмитит для модели product_attribute_value события с
 * data = {id} строки значения (имя — catalog_attributes.product-attribute-value.deleted,
 * kebab-case от имени модели). К моменту доставки события строка уже
 * soft-deleted, а consume определения индекса имеет доступ только к remote
 * query (context.container модуля поиска ограничен query и logger), который
 * не возвращает soft-deleted записи — товар из такого события не резолвится.
 *
 * Подписчик резолвит затронутые товары через сервис модуля
 * (listProductAttributeValues c withDeleted) и повторно подает событие
 * (уже с product_id в payload) в официальный ingestion-конвейер —
 * searchModule.ingest, тот же вход, которым пользуется встроенный
 * search-ingestion подписчик Medusa. Второго индексатора нет: документы
 * собирает то же самое определение индекса products.
 */

/** Имя события, под которым обогащенное событие маршрутизируется в consume. */
const VALUE_DELETED_EVENT = "catalog_attributes.product-attribute-value.deleted"

export default async function catalogAttributeValueDeleted({
  event,
  container,
}: SubscriberArgs<{ id?: string | string[] }>): Promise<void> {
  const rawId = event.data?.id
  const valueIds = Array.isArray(rawId) ? rawId : rawId ? [String(rawId)] : []
  if (!valueIds.length) {
    return
  }

  let related: Record<string, string[]>
  if (event.name === "product.product-variant.deleted") {
    const rows = await container.resolve<IProductModuleService>(Modules.PRODUCT)
      .listProductVariants({ id: valueIds }, { withDeleted: true, select: ["id", "product_id"] })
    related = { product_id: [...new Set(rows.map(row => row.product_id).filter((id): id is string => Boolean(id)))] }
  } else if (event.name === "pricing.price.deleted") {
    const rows = await container.resolve<IPricingModuleService>(Modules.PRICING)
      .listPrices({ id: valueIds }, { withDeleted: true, select: ["id", "price_set_id"] })
    related = { price_set_id: [...new Set(rows.map(row => row.price_set_id).filter((id): id is string => Boolean(id)))] }
  } else if (event.name.startsWith("inventory.")) {
    const inventory = container.resolve<IInventoryService>(Modules.INVENTORY)
    const rows = event.name === "inventory.inventory-level.deleted"
      ? await inventory.listInventoryLevels({ id: valueIds }, { withDeleted: true, select: ["id", "inventory_item_id"] })
      : await inventory.listReservationItems({ id: valueIds }, { withDeleted: true, select: ["id", "inventory_item_id"] })
    related = { inventory_item_id: [...new Set(rows.map(row => row.inventory_item_id))] }
  } else {
    const rows = await container.resolve<CatalogAttributeModuleService>(CATALOG_ATTRIBUTES_MODULE)
      .listProductAttributeValues({ id: valueIds }, { withDeleted: true })
    related = { product_id: [...new Set(rows.map(row => row.product_id))] }
  }
  if (!Object.values(related).some(ids => ids.length)) return

  const searchService = container.resolve<SearchTypes.ISearchModuleService>(
    Modules.SEARCH
  )

  await searchService.ingest({
    name: event.name,
    data: { id: valueIds, ...related },
    metadata: event.metadata,
  } satisfies Event<Record<string, unknown>>)
}

export const config: SubscriberConfig = {
  event: [VALUE_DELETED_EVENT, "product.product-variant.deleted", "pricing.price.deleted",
    "inventory.inventory-level.deleted", "inventory.reservation-item.deleted"],
  context: { subscriberId: "catalog-attribute-values-search-sync" },
}
