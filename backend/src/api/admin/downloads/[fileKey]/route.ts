import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  contentDispositionForKey,
  contentTypeForKey,
  downloadStream,
  resolvePrivateDownloadFile,
} from "../download-file"

/**
 * GET /admin/downloads/:fileKey — защищенное скачивание приватных файлов
 * (этап 8.7.2.2, решение №54 п. 2 в docs/PROGRESS.md; ADR —
 * docs/catalog-import-export.md §15.5).
 *
 * Обслуживает ТОЛЬКО приватные файлы провайдера file-protected (ключи
 * `private-*`, каталог вне web-root): исходные CSV импорта, файлы экспортов
 * (товары/заказы/покупатели/остатки), chunk-файлы импорта. Именно эту
 * ссылку провайдер возвращает из getPresignedDownloadUrl и платформа
 * запекает в feed-уведомление экспорта, которым пользуется штатный
 * Admin UI (колокольчик → `<a href download>` с cookie-сессией).
 *
 * Авторизация — ШТАТНАЯ, без собственной проверки прав и без authorize-
 * политик: маршрут под `/admin`, ядро применяет authenticate("user",
 * [bearer, session, api-key]); RBAC-модуль в self-hosted лицензируемый и
 * не подключен — доступ «любой аутентифицированный админ», собственных
 * обещаний RBAC нет до отдельного аудита (ADR §15.8).
 *
 * Аноним, customer JWT и publishable API key получают 401 от штатной auth;
 * несуществующий ключ, path traversal и symlink escape — неотличимый 404.
 *
 * Ответ: стриминг (файл не буферизуется), `Content-Disposition: attachment`,
 * `Cache-Control: private, no-store` (приватные данные не кешируются),
 * `X-Content-Type-Options: nosniff`, Content-Type по whitelist расширений.
 * Range-запросы — вне V1 (YAGNI).
 */
export async function GET(
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
): Promise<void> {
  const fileKey = req.params.fileKey ?? ""

  const resolved = await resolvePrivateDownloadFile(fileKey)
  if (resolved === null) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "File not found")
  }

  res.setHeader("Content-Type", contentTypeForKey(fileKey))
  res.setHeader("Content-Disposition", contentDispositionForKey(fileKey))
  res.setHeader("Cache-Control", "private, no-store")
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("Content-Length", String(resolved.size))
  res.status(200)

  const stream = downloadStream(resolved.realPath)
  // Заголовки уже отправлены: при ошибке стрима (файл удален между stat и
  // open) прерываем соединение — статус-код сменить поздно.
  stream.on("error", () => {
    res.destroy()
  })
  stream.pipe(res)
}
