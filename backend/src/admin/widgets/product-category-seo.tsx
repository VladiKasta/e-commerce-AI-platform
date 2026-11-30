import { defineWidgetConfig } from "@medusajs/admin-sdk"

import { CommerceSeoWidget } from "../components/commerce/commerce-seo-widget"

/**
 * Виджет «SEO категории» в карточке категории Medusa Admin (этап 8.3).
 *
 * Зона product_category.details.side.before (подтверждена аудитом 8.1 §6).
 * Данные — только штатные Admin API (GET/POST
 * /admin/product-categories/:id), хранение — metadata.seo (контракт 8.2).
 */

const entityConfig = {
  heading: "SEO категории",
  entityKey: "product_category",
  retrievePath: (id: string) => `/admin/product-categories/${id}`,
  updatePath: (id: string) => `/admin/product-categories/${id}`,
  queryKey: ["commerce-seo", "product-category"],
} as const

const ProductCategorySeoWidget = ({ data }: { data: { id: string } }) => (
  <CommerceSeoWidget data={data} config={entityConfig} />
)

export const config = defineWidgetConfig({
  zone: "product_category.details.side.before",
})

export default ProductCategorySeoWidget
