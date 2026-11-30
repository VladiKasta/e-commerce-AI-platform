import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { uploadFilesWorkflow } from "@medusajs/medusa/core-flows"
import { MedusaError } from "@medusajs/framework/utils"

import { classifyUploadAccess } from "../../middlewares/upload-protection"

/**
 * Переопределение ШТАТНОГО POST /admin/uploads (этап 8.7.2.2, решение №54
 * п. 3 в docs/PROGRESS.md; ADR — docs/catalog-import-export.md §15.5).
 *
 * Файл маршрута с тем же путем заменяет ядерный — документированное
 * поведение RoutesLoader («the route registered afterwards will override
 * the one registered first»; ядро грузится первым, проект — последним).
 * Единственное отличие от ядра: `access` назначается по типу файла —
 * изображения public (статика, прежние URL), CSV импорта и все прочие
 * private (каталог вне web-root через провайдер file-protected). Ядро 2.23
 * здесь жестко кодирует `access: "public"`, из-за чего исходный CSV импорта
 * попадал в публичный static — корень блокера конфиденциальности 8.7.2.
 *
 * Сохраняется ВСЁ штатное окружение маршрута:
 * - авторизация: authenticate("user") на /admin + authorize(file:create)
 *   из middleware ядра, а также protectUploads 7.6/8.7.2 и guard удаления
 *   из src/api/middlewares.ts (middleware применяются до обработчика);
 * - multipart-контракт: multer ядра (`upload.array("files")`, memoryStorage)
 *   кладет файлы в req.files ДО обработчика — тело ниже не трогает парсинг;
 * - контракт ответа `{files: [{id, url}]}` — им пользуется штатный Admin UI
 *   (медиатека товаров, CSV-импорт) и Admin-виджеты проекта;
 * - лимиты и проверки MIME/содержимого (upload-protection.ts) не ослаблены.
 *
 * Откат: удалить этот файл — ядро снова отвечает само (проверка
 * совместимости при minor-обновлениях Medusa — docs/upgrading.md).
 */

/** multer ядра кладет распарсенные файлы в req.files (memoryStorage). */
interface UploadRequest extends MedusaRequest {
  files?: Array<{
    originalname: string
    mimetype: string
    buffer: Buffer
  }>
}

export async function POST(
  req: MedusaRequest,
  res: MedusaResponse
): Promise<void> {
  const input = (req as UploadRequest).files
  if (!input?.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "No files were uploaded")
  }

  const { result } = await uploadFilesWorkflow(req.scope).run({
    input: {
      files: input.map((file) => ({
        filename: file.originalname,
        mimeType: file.mimetype,
        content: file.buffer.toString("base64"),
        access: classifyUploadAccess(file.originalname),
      })),
    },
  })

  res.status(200).json({ files: result })
}
