import { writeContentUrl } from "../../../../utils/url-redirects"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type {
  AdminCreateContentNewsType,
  AdminListContentNewsParamsType,
} from "../validators"
import {
  assertFilesExist,
  assertRegisteredForms,
  newsCategoryLockKey,
  newsFileIds,
  resolveContentService,
  unwrapRecord,
  withContentLock,
  type ContentNewsRow,
} from "../utils"
import type {
  AdminContentNewsResponse,
  AdminContentNewsListResponse,
} from "../../../../types/content-api"

/**
 * GET /admin/content/news — список новостей.
 * Фильтры: q (title/slug), status, category_id; пагинация; сортировка
 * updated_at DESC, id ASC.
 *
 * POST /admin/content/news — создание новости (zod-контракт модуля).
 * Категория проверяется сервисом; назначение категории сериализуется
 * advisory-локом Locking Module против конкурентного удаления категории
 * (иначе между проверкой «категория существует» и записью проскакивает
 * DELETE категории — TOCTOU этапа 7.5).
 */
export async function GET(
  req: AuthenticatedMedusaRequest<never, AdminListContentNewsParamsType>,
  res: MedusaResponse<AdminContentNewsListResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const { q, status, category_id, limit, offset } = req.validatedQuery

  const filters: Record<string, unknown> = {}
  if (status !== undefined) {
    filters.status = status
  }
  if (category_id !== undefined) {
    filters.category_id = category_id
  }
  const rows = await service.listContentNews(filters as never)

  const normalized = q?.trim().toLowerCase()
  const filtered = normalized
    ? rows.filter(
        (row) =>
          row.title.toLowerCase().includes(normalized) ||
          row.slug.toLowerCase().includes(normalized)
      )
    : rows

  const sorted = [...filtered].sort(
    (a, b) =>
      new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime() ||
      a.id.localeCompare(b.id)
  )

  res.json({
    content_news: sorted.slice(offset, offset + limit),
    count: sorted.length,
    limit,
    offset,
  })
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminCreateContentNewsType>,
  res: MedusaResponse<AdminContentNewsResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const body = req.validatedBody as Record<string, unknown>

  await assertRegisteredForms(req.scope, (body as Record<string, unknown>).form_slugs)
  await assertFilesExist(req.scope, newsFileIds(body), "Новость")

  const create = async () => writeContentUrl(req.scope, "news", body.slug, undefined, async () => unwrapRecord<ContentNewsRow>(await service.createNews(body)))

  const news = unwrapRecord<ContentNewsRow>(
    typeof body.category_id === "string"
      ? await withContentLock(req.scope, newsCategoryLockKey(body.category_id), create)
      : await create()
  )
  res.status(201).json({ content_news: news })
}
