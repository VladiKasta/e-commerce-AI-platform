import { categoryPath, categoryPositions } from "../../utils/category-attributes"
import type {
  AttributeDataType,
  AttributeFilterType,
} from "../../modules/catalog-attributes"

/**
 * Типы и API-клиент Admin API характеристик каталога для расширений
 * Medusa Admin (этап 3.5.1).
 *
 * Запросы выполняются обычным fetch в том же origin, что и Medusa Admin
 * (бандл расширений исполняется внутри dashboard): аутентификация —
 * session cookie (credentials: "include"), как у штатных страниц админки.
 * Новых зависимостей не требуется (@tanstack/react-query уже входит в
 * backend-зависимости и используется бандлом админки).
 *
 * Союзные типы значений импортируются из модуля (import type — стирается
 * при компиляции, серверный код в бандл не попадает). Остальные контракты
 * зеркалируют docs/api.md (маршруты 15–26).
 */

export type { AttributeDataType, AttributeFilterType }

export interface AttributeOptionDTO {
  id: string
  attribute_id?: string
  value: string
  label: string
  position: number
}

export interface AttributeDTO {
  id: string
  code: string
  name: string
  data_type: AttributeDataType
  filter_type: AttributeFilterType
  unit: string | null
  filterable: boolean
  /** Не отображается в UI: флаг не потребляется индексатором (техдолг). */
  searchable: boolean
  position: number
  option_title: string | null
  options: AttributeOptionDTO[]
  categories: Array<{ id: string; category_id: string; position: number }>
}

export interface AttributeListResponse {
  attributes: AttributeDTO[]
  count: number
  limit: number
  offset: number
}

export interface AttributeResponse {
  attribute: AttributeDTO
}

export interface AttributeOptionsResponse {
  attribute_options: AttributeOptionDTO[]
}

export interface AttributeOptionResponse {
  attribute_option: AttributeOptionDTO
}

export interface DeleteResponse {
  id: string
  object: string
  deleted: boolean
}

export interface CategoryAttributesResponse {
  category_attributes: Array<{
    id: string
    category_id: string
    position: number
  }>
}

export interface ProductCategoryDTO {
  id: string
  name: string
  handle: string
}

export interface ProductCategoriesResponse {
  product_categories: ProductCategoryDTO[]
  count: number
}

export interface ProductAttributeValueDTO {
  id: string
  attribute_id: string
  product_id: string
  variant_id: string | null
  text_value: string | null
  numeric_value: number | null
  boolean_value: boolean | null
}

export interface ProductAttributeValuesResponse {
  product_attribute_values: ProductAttributeValueDTO[]
}

export interface ProductWithCategoriesResponse {
  product: {
    id: string
    title: string
    categories: Array<{ id: string; name: string; handle: string; mpath: string }>
  }
}

/** Примитивное значение строки характеристики (заполнена одна из колонок). */
export function readRawValue(
  row: ProductAttributeValueDTO
): string | number | boolean | null {
  if (row.text_value !== null && row.text_value !== undefined) {
    return row.text_value
  }
  if (row.numeric_value !== null && row.numeric_value !== undefined) {
    // Float32 в PostgreSQL дает артефакты точности (4.7 → 4.699999809…):
    // нормализуем для отображения и сравнения.
    return Math.round(row.numeric_value * 1e6) / 1e6
  }
  if (row.boolean_value !== null && row.boolean_value !== undefined) {
    return row.boolean_value
  }
  return null
}

export const DATA_TYPE_LABELS: Record<AttributeDataType, string> = {
  text: "Текст",
  number: "Число",
  boolean: "Флажок",
  select: "Выбор одного значения",
  multi_select: "Выбор нескольких значений",
}

export const FILTER_TYPE_LABELS: Record<AttributeFilterType, string> = {
  checkbox: "Чек-боксы",
  select: "Выпадающий список",
  radio: "Радио-кнопки",
  range: "Диапазон",
  color: "Цвет",
  boolean: "Да/Нет",
}

export const valueFilters = ["checkbox", "select", "radio", "color"] as const

// catalog-search определяет диапазон и флаг по типу данных.
export function attributeFields(type: AttributeDataType, filter: AttributeFilterType, filterable: boolean) {
  const numeric = type === "number"
  const logical = type === "boolean"
  const choice = type === "select" || type === "multi_select"
  const filterType: AttributeFilterType = numeric ? "range" : logical ? "boolean"
    : filter === "range" || filter === "boolean" ? "checkbox" : filter
  return {
    filterType,
    chooseFilter: filterable && !numeric && !logical,
    unit: numeric,
    variantOption: !numeric && !logical,
    options: choice ? "choices" : filterable && !numeric ? "labels" : null,
  } as const
}

type RequestOptions = {
  method?: string
  body?: unknown
}

// Транспорт выделен в общий lib/admin-fetch.ts (этап 7.7: второй потребитель —
// контент); переиспользуем его здесь же.
import { adminFetch as sharedAdminFetch } from "./admin-fetch"

export async function adminFetch<T>(
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  return sharedAdminFetch<T>(path, options)
}

// ── Ресурс «характеристики» ───────────────────────────────────────────────

export const attributesApi = {
  list: () => adminFetch<AttributeListResponse>("/admin/catalog-attributes?limit=100"),

  retrieve: (id: string) =>
    adminFetch<AttributeResponse>(`/admin/catalog-attributes/${id}`),

  create: (body: {
    code: string
    name: string
    data_type: AttributeDataType
    filter_type: AttributeFilterType
    unit?: string | null
    filterable: boolean
    position: number
    option_title?: string | null
    options?: Array<{ value: string; label: string }>
  }) =>
    adminFetch<AttributeResponse>("/admin/catalog-attributes", {
      method: "POST",
      body,
    }),

  update: (
    id: string,
    body: Partial<{
      name: string
      filter_type: AttributeFilterType
      unit: string | null
      filterable: boolean
      position: number
      option_title: string | null
    }>
  ) =>
    adminFetch<AttributeResponse>(`/admin/catalog-attributes/${id}`, {
      method: "POST",
      body,
    }),

  delete: (id: string) =>
    adminFetch<DeleteResponse>(`/admin/catalog-attributes/${id}`, {
      method: "DELETE",
    }),

  /**
   * Идемпотентная замена всего набора привязок к категориям:
   * порядок массива задает position (docs/api.md, маршрут 23).
   */
  setCategories: (id: string, categoryIds: string[]) =>
    adminFetch<CategoryAttributesResponse>(
      `/admin/catalog-attributes/${id}/categories`,
      { method: "POST", body: { category_ids: categoryIds } }
    ),

  // ── Допустимые значения ────────────────────────────────────────────────

  addOptions: (
    id: string,
    options: Array<{ value: string; label: string; position?: number }>
  ) =>
    adminFetch<AttributeOptionsResponse>(
      `/admin/catalog-attributes/${id}/options`,
      { method: "POST", body: { options } }
    ),

  updateOption: (
    id: string,
    optionId: string,
    body: { label?: string; position?: number }
  ) =>
    adminFetch<AttributeOptionResponse>(
      `/admin/catalog-attributes/${id}/options/${optionId}`,
      { method: "POST", body }
    ),

  deleteOption: (id: string, optionId: string) =>
    adminFetch<DeleteResponse>(
      `/admin/catalog-attributes/${id}/options/${optionId}`,
      { method: "DELETE" }
    ),
}

// ── Ресурс «категории каталога» (штатный Admin API Medusa) ────────────────

/** Имена категорий для отображения привязок (базовые поля, seed ≤ 100). */
export const categoriesApi = {
  list: () =>
    adminFetch<ProductCategoriesResponse>(
      "/admin/product-categories?limit=100&fields=+handle"
    ),
}

// ── Ресурс «значения характеристик товара» (маршруты 24–26) ──────────────

export const productAttributeValuesApi = {
  list: (productId: string) =>
    adminFetch<ProductAttributeValuesResponse>(
      `/admin/products/${productId}/attribute-values`
    ),

  /**
   * Идемпотентная перезапись значений: для каждой пары
   * (характеристика × товар) набор заменяется целиком (маршрут 25).
   */
  set: (
    productId: string,
    values: Array<{ attribute_id: string; value: string | number | boolean }>
  ) =>
    adminFetch<ProductAttributeValuesResponse>(
      `/admin/products/${productId}/attribute-values`,
      { method: "POST", body: { values } }
    ),

  /** Удаление всех значений одной характеристики уровня товара (маршрут 26). */
  clear: (productId: string, attributeId: string) =>
    adminFetch<{
      ids: string[]
      object: string
      deleted: boolean
      product_id: string
      attribute_id: string
      variant_id: string | null
    }>(
      `/admin/products/${productId}/attribute-values?attribute_id=${attributeId}`,
      { method: "DELETE" }
    ),
}

/** Категории товара (для вычисления доступных характеристик виджета). */
// Match the native Medusa 2.23 product detail prefix: useUpdateProduct
// invalidates ["products", "detail", id] after an organization/category edit.
// Keep the projection in the key to avoid sharing a partial response with other views.
const PRODUCT_CATEGORY_FIELDS = "+categories.id,+categories.name,+categories.handle,+categories.mpath"
export const productCategoriesQueryKey = (productId: string) =>
  ["products", "detail", productId, { query: { fields: PRODUCT_CATEGORY_FIELDS } }] as const

export const productCategoriesOf = (productId: string) =>
  adminFetch<ProductWithCategoriesResponse>(
    `/admin/products/${productId}?fields=${PRODUCT_CATEGORY_FIELDS}`
  )

/**
 * Характеристики, доступные товару, по семантике backend:
 *  - товар без категорий → все характеристики (каталог без категории);
 *  - ветка без привязок → все характеристики;
 *  - иначе → собственные и унаследованные характеристики;
 *  - объединение категорий без дубликатов;
 *  - характеристики с назначенными значениями — всегда (редактирование
 *    и удаление доступны независимо от категорий).
 * Характеристики со штатной опцией (option_title) исключены.
 */
export function computeAvailableAttributes(
  allAttributes: AttributeDTO[],
  productCategories: Array<{ id: string; mpath?: string }>,
  assignedByAttribute: Map<string, Array<string | number | boolean>>
): AttributeDTO[] {
  const assignedIds = new Set(assignedByAttribute.keys())

  const scoped = (() => {
    if (productCategories.length === 0) {
      return allAttributes
    }

    const bindings = allAttributes.flatMap((attribute) =>
      attribute.categories.map((binding) => ({ ...binding, attribute_id: attribute.id }))
    )
    const scope = new Set<string>()
    for (const category of productCategories) {
      const positions = categoryPositions(categoryPath(category), bindings)
      if (!positions.size) {
        return allAttributes
      }
      for (const id of positions.keys()) {
        scope.add(id)
      }
    }
    return allAttributes.filter((attribute) => scope.has(attribute.id))
  })()

  return [...scoped, ...allAttributes.filter((a) => assignedIds.has(a.id) && !scoped.includes(a))]
    .filter((attribute) => !attribute.option_title)
    .sort((a, b) => a.position - b.position)
}
