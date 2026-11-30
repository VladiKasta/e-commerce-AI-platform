import { defineWidgetConfig } from "@medusajs/admin-sdk"

import { CommerceSeoWidget } from "../components/commerce/commerce-seo-widget"

/**
 * Виджет «SEO товара» в карточке товара Medusa Admin (этап 8.3).
 *
 * Зона product.details.side.before (подтверждена аудитом 8.1 §6):
 * боковая колонка, рядом со штатным блоком Metadata; не конфликтует с
 * виджетом характеристик 3.5.3 в product.details.after. Данные — только
 * штатные Admin API (GET/POST /admin/products/:id), хранение — metadata.seo
 * (контракт 8.2).
 */

const entityConfig = {
  heading: "SEO товара",
  entityKey: "product",
  retrievePath: (id: string) => `/admin/products/${id}`,
  updatePath: (id: string) => `/admin/products/${id}`,
  queryKey: ["commerce-seo", "product"],
} as const

const ProductSeoWidget = ({ data }: { data: { id: string } }) => (
  <CommerceSeoWidget data={data} config={entityConfig} />
)

export const config = defineWidgetConfig({
  zone: "product.details.side.before",
})

export default ProductSeoWidget
