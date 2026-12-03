import { writeContentUrl } from "../../../../utils/url-redirects"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type {
  AdminCreateContentPageType,
  AdminListContentPagesParamsType,
} from "../validators"
import {
  assertFilesExist,
  assertRegisteredForms,
  pageFileIds,
  resolveContentService,
  unwrapRecord,
  type ContentPageRow,
} from "../utils"
import type {
  AdminContentPageResponse,
  AdminContentPagesListResponse,
} from "../../../../types/content-api"

/**
 * GET /admin/content/pages — список информационных страниц.
 * Фильтры: q (поиск по title/slug), status; пагинация limit/offset;
 * сортировка детерминированная: updated_at DESC, id ASC.
 *
 * POST /admin/content/pages — создание страницы (zod-контракт модуля:
 * slug kebab-case без зарезервированных, Markdown без HTML и с
 * безопасными ссылками, строгий SEO-JSON). file_id SEO (OG) проверяется
 * на существование в File Module.
 *
 * Валидация: src/api/middlewares.ts (validateAndTransformQuery/Body).
 * Авторизация: штатная для всех /admin/* (Bearer JWT/сессия Medusa Admin).
 */
export async function GET(
  req: AuthenticatedMedusaRequest<never, AdminListContentPagesParamsType>,
  res: MedusaResponse<AdminContentPagesListResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const { q, status, limit, offset } = req.validatedQuery

  const filters: Record<string, unknown> = {}
  if (status !== undefined) {
    filters.status = status
  }
  const rows = await service.listContentPages(filters as never)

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
    content_pages: sorted.slice(offset, offset + limit),
    count: sorted.length,
    limit,
    offset,
  })
}

export async function POST(
  req: AuthenticatedMedusaRequest<AdminCreateContentPageType>,
  res: MedusaResponse<AdminContentPageResponse>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const body = req.validatedBody

  await assertRegisteredForms(req.scope, (body as Record<string, unknown>).form_slugs)
  await assertFilesExist(req.scope, pageFileIds(body as Record<string, unknown>), "Страница")

  const page = await writeContentUrl(req.scope, "page", body.slug, undefined, async () => unwrapRecord<ContentPageRow>(await service.createPage(body as Record<string, unknown>)))
  res.status(201).json({ content_page: page })
}
