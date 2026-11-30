import { defineWidgetConfig } from "@medusajs/admin-sdk"

import { CommerceSeoWidget } from "../components/commerce/commerce-seo-widget"

/**
 * Виджет «SEO коллекции» в карточке коллекции Medusa Admin (этап 8.3).
 *
 * Зона product_collection.details.after — единственная подтвержденная
 * зона тела страницы (side-зон у коллекции в Medusa 2.23 нет, аудит 8.1
 * §6; несуществующие зоны не используются). Данные — только штатные
 * Admin API (GET/POST /admin/collections/:id), хранение — metadata.seo
 * (контракт 8.2).
 */

const entityConfig = {
  heading: "SEO коллекции",
  entityKey: "collection",
  retrievePath: (id: string) => `/admin/collections/${id}`,
  updatePath: (id: string) => `/admin/collections/${id}`,
  queryKey: ["commerce-seo", "product-collection"],
} as const

const ProductCollectionSeoWidget = ({ data }: { data: { id: string } }) => (
  <CommerceSeoWidget data={data} config={entityConfig} />
)

export const config = defineWidgetConfig({
  zone: "product_collection.details.after",
})

export default ProductCollectionSeoWidget
