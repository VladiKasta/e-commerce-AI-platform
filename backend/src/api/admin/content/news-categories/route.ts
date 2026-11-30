import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type {
  AdminListNewsCategoriesParamsType,
  AdminUpsertNewsCategoryType,
} from "../validators"
import {
  resolveContentService,
  unwrapRecord,
  type NewsCategoryRow,
} from "../utils"
import type {
  AdminNewsCategoryResponse,
  AdminNewsCategoriesListResponse,
} from "../../../../types/content-api"

/**
 * GET /admin/content/news-categories — рубрикатор (включая скрытые —
 * is_visible влияет только на публичный Store API). Фильтр q (title/slug),
 * пагинация; сортировка rank ASC, slug ASC.
 *
 * POST /admin/content/news-categories — создание категории (slug
 * kebab-case, уникальность среди неудаленных).
 */
export async function GET(
  req: AuthenticatedMedusaRequest<never, AdminListNewsCategoriesParamsType>,
  res: MedusaResponse<AdminNewsCategoriesListResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const { q, limit, offset } = req.validatedQuery

  const rows = await service.listNewsCategories()
  const normalized = q?.trim().toLowerCase()
  const filtered = normalized
    ? rows.filter(
        (row) =>
          row.title.toLowerCase().includes(normalized) ||
          row.slug.toLowerCase().includes(normalized)
      )
    : rows

  const sorted = [...filtered].sort(
    (a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.slug.localeCompare(b.slug)
  )

  res.json({
    news_categories: sorted.slice(offset, offset + limit),
    count: sorted.length,
    limit,
    offset,
  })
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminUpsertNewsCategoryType>,
  res: MedusaResponse<AdminNewsCategoryResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const category = unwrapRecord<NewsCategoryRow>(
    await service.createNewsCategory(req.validatedBody as Record<string, unknown>)
  )
  res.status(201).json({ news_category: category })
}
