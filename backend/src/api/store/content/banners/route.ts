import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import type { StoreListBannersParamsType } from "../validators"
import {
  bannerScheduleTtlSeconds,
  cachedResponseBounded,
  contentCacheKeys,
  contentCacheTtlSeconds,
} from "../cache"
import {
  projectBanner,
  resolveFileModule,
  resolveContentService,
} from "../utils"
import type { StoreBanner } from "../../../../types/content-api"

/**
 * GET /store/content/banners — активные баннеры.
 *
 * Серверный фильтр (клиент не может его изменить):
 * - is_active = true;
 * - окно показа включительно по UTC: starts_at ≤ now (null — не
 *   ограничено), now ≤ ends_at (null — не ограничено);
 * - placement — закрытый набор слотов витрины; без параметра — баннеры
 *   всех слотов (аддитивное расширение 7.8: контракт ContentSource
 *   допускает запрос без слота, как локальный источник 7.2).
 *
 * Scheduled Job активации/деактивации не нужен — фильтр по текущему
 * времени сервера точен на каждом запросе (решение 7.5; семантика
 * границ 7.3–7.4 сохранена). Сортировка sort_order ASC, slug ASC.
 * Баннер с недоступным изображением (файл удален из File Module)
 * пропускается.
 *
 * Кеш (7.8): ответ кешируется в штатном Cache Module с TTL, не превышающим
 * времени до ближайшей границы расписания ЛЮБОГО баннера слота (включая
 * будущие — их еще нет в ответе): появление/исчезновение баннера по
 * расписанию происходит без события изменения модели, поэтому запись кеша
 * истекает ровно к границе. Изменения самих баннеров (создание/правка/
 * отключение) инвалидируются подписчиком content-events по событиям
 * `content.banner.*`.
 */
export async function GET(
  req: MedusaStoreRequest<never, StoreListBannersParamsType>,
  res: MedusaResponse<StoreBanner[]>
): Promise<void> {
  const service = resolveContentService(req.scope)
  const fileModule = resolveFileModule(req.scope)
  const { placement } = req.validatedQuery

  const banners = await cachedResponseBounded<StoreBanner[]>(
    req.scope,
    contentCacheKeys.banners(placement),
    contentCacheTtlSeconds(),
    async () => {
      const rows = (await service.listBanners({
        ...(placement !== undefined ? { placement } : {}),
        is_active: true,
      } as never)) as Array<Record<string, unknown>>

      // TTL считаем по строкам ДО фильтра расписания: будущие баннеры
      // отсутствуют в текущем ответе, но ограничивают срок записи кеша.
      const ttl = bannerScheduleTtlSeconds(rows, contentCacheTtlSeconds())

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

      const projected = await Promise.all(sorted.map((row) => projectBanner(fileModule, row)))
      return { value: projected.filter((banner): banner is StoreBanner => banner !== null), ttl }
    }
  )

  res.json(banners)
}
