import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { StoreListBannersParamsType } from "../validators"
import {
  projectBanner,
  resolveFileModule,
  resolveContentService,
} from "../utils"
import type { StoreBanner } from "../../../../types/content-api"

/**
 * GET /store/content/banners?placement=home-top — активные баннеры слота.
 *
 * Серверный фильтр (клиент не может его изменить):
 * - is_active = true;
 * - окно показа включительно по UTC: starts_at ≤ now (null — не
 *   ограничено), now ≤ ends_at (null — не ограничено);
 * - placement — закрытый набор слотов витрины (обязательный параметр).
 *
 * Scheduled Job активации/деактивации не нужен — фильтр по текущему
 * времени сервера точен на каждом запросе (решение 7.5; семантика
 * границ 7.3–7.4 сохранена). Сортировка sort_order ASC, slug ASC.
 * Баннер с недоступным изображением (файл удален из File Module)
 * пропускается. Кеширование — этап 7.8.
 */
export async function GET(
  req: MedusaStoreRequest<never, StoreListBannersParamsType>,
  res: MedusaResponse<StoreBanner[]>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const fileModule = resolveFileModule(req.scope)
  const { placement } = req.validatedQuery

  const rows = (await service.listBanners({
    placement,
    is_active: true,
  } as never)) as Array<Record<string, unknown>>

  const now = Date.now()
  const active = rows.filter((row) => {
    const startsAt = row.starts_at == null ? null : new Date(row.starts_at as string).getTime()
    const endsAt = row.ends_at == null ? null : new Date(row.ends_at as string).getTime()
    return (startsAt === null || startsAt <= now) && (endsAt === null || now <= endsAt)
  })

  const sorted = active.sort(
    (a, b) =>
      ((a.sort_order as number) ?? 0) - ((b.sort_order as number) ?? 0) ||
      String(a.slug).localeCompare(String(b.slug))
  )

  const banners = await Promise.all(sorted.map((row) => projectBanner(fileModule, row)))
  res.json(banners.filter((banner): banner is StoreBanner => banner !== null))
}
