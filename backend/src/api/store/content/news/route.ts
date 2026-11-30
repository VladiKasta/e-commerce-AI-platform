import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { StoreListContentNewsParamsType } from "../validators"
import {
  byPublishedAtDescSlugAsc,
  projectNews,
  resolveFileModule,
  resolveContentService,
} from "../utils"
import type { StoreContentNewsResponse } from "../../../../types/content-api"

/**
 * GET /store/content/news — опубликованные новости.
 *
 * Фильтр `category` — slug рубрики. Поведение фильтра по скрытой
 * рубрике (зафиксировано этапом 7.5): её опубликованные новости
 * ВОЗВРАЩАЮТСЯ (новости скрытой рубрики остаются доступными — решение
 * №47), но DTO новости не раскрывает данные самой рубрики (category
 * опускается). Несуществующий/удаленный slug рубрики — пустой результат
 * (total: 0), как в контракте локального источника 7.2.
 *
 * DTO category раскрывается только для существующей ВИДИМОЙ рубрики
 * (в т.ч. в списке без фильтра); скрытая и отсутствующая — опускается.
 *
 * Сортировка publishedAt DESC (slug ASC), пагинация limit/offset.
 */
export async function GET(
  req: MedusaStoreRequest<never, StoreListContentNewsParamsType>,
  res: MedusaResponse<StoreContentNewsResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const fileModule = resolveFileModule(req.scope)
  const { category, limit, offset } = req.validatedQuery

  const filters: Record<string, unknown> = { status: "published" }
  /** Рубрика, по которой отфильтрован список (для оптимизации резолвинга). */
  let filterCategory: CategoryRow | null = null

  if (category !== undefined) {
    const categories = (await service.listNewsCategories({
      slug: category,
    } as never)) as CategoryRow[]
    filterCategory = categories[0] ?? null
    if (filterCategory === null) {
      // Несуществующая рубрика — пустой результат (семантика 7.2).
      res.json({ items: [], total: 0, limit, offset })
      return
    }
    filters.category_id = filterCategory.id
  }

  const rows = (await service.listContentNews(filters as never)) as Array<Record<string, unknown>>
  const sorted = rows.sort(byPublishedAtDescSlugAsc)
  const page = sorted.slice(offset, offset + limit)

  // Категории страницы новостей: пачкой по id (без N+1).
  const categoryIds = [
    ...new Set(
      page
        .map((row) => (typeof row.category_id === "string" ? row.category_id : null))
        .filter((id): id is string => id !== null)
    ),
  ]
  const categoriesById = new Map<string, CategoryRow>()
  if (categoryIds.length > 0) {
    const categories = (await service.listNewsCategories({
      id: categoryIds,
    } as never)) as CategoryRow[]
    for (const row of categories) {
      categoriesById.set(row.id, row)
    }
  }

  const items = await Promise.all(
    page.map(async (row) => {
      const resolved =
        filterCategory ??
        (typeof row.category_id === "string"
          ? (categoriesById.get(row.category_id) ?? null)
          : null)
      // Скрытая рубрика не раскрывается: новости доступны, данные рубрики — нет.
      const visible = resolved !== null && resolved.is_visible ? resolved : null
      return projectNews(fileModule, row, visible)
    })
  )

  res.json({
    items,
    total: sorted.length,
    limit,
    offset,
  })
}

type CategoryRow = { id: string; slug: string; title: string; is_visible: boolean }
