/**
 * Клиент Admin API загрузки файлов (штатный Upload API) для расширений
 * Medusa Admin (этап 7.6).
 *
 * Запросы выполняются fetch в том же origin, что и Medusa Admin (бандл
 * расширений исполняется внутри dashboard): аутентификация — session
 * cookie (credentials: "include"), как у штатных страниц админки и
 * lib/catalog-attributes.ts.
 *
 * Клиентская проверка расширения — только быстрая обратная связь;
 * обязательная серверная защита (размер, количество, фактическое
 * содержимое по magic bytes, SVG, исполняемые форматы) выполняется
 * middleware POST /admin/uploads (backend/src/api/middlewares/upload-protection.ts).
 */

export interface UploadedFile {
  id: string
  url: string
  filename?: string
  mime_type?: string | null
}

interface UploadFilesResponse {
  files: UploadedFile[]
}

/** Разрешенные форматы изображений (единый набор с серверной защитой загрузок). */
export const ALLOWED_IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp"] as const

export function isAllowedImageExtension(filename: string): boolean {
  const ext = filename.split(".").pop()?.toLowerCase() ?? ""
  return (ALLOWED_IMAGE_EXTENSIONS as readonly string[]).includes(ext)
}

function imageAltFromFilename(filename: string): string {
  const base = filename.replace(/\.[^.]+$/, "")
  return base.replace(/[-_]+/g, " ").trim().slice(0, 255)
}

export { imageAltFromFilename }

/** Загрузка файлов через штатный POST /admin/uploads (multipart "files"). */
export async function uploadFiles(files: File | File[]): Promise<UploadedFile[]> {
  const list = Array.isArray(files) ? files : [files]
  const body = new FormData()
  for (const file of list) {
    body.append("files", file, file.name)
  }
  const response = await fetch("/admin/uploads", {
    method: "POST",
    credentials: "include",
    body,
  })
  if (!response.ok) {
    const message = await errorMessage(response)
    throw new Error(message)
  }
  const data = (await response.json()) as UploadFilesResponse
  return data.files ?? []
}

/** Загрузка одного файла-изображения для MediaField/RichTextImageUploadButton. */
export async function uploadImageFile(file: File): Promise<UploadedFile> {
  if (!isAllowedImageExtension(file.name)) {
    throw new Error(
      `Формат не поддерживается: разрешены ${ALLOWED_IMAGE_EXTENSIONS.join(", ")}`
    )
  }
  const [uploaded] = await uploadFiles(file)
  if (!uploaded) {
    throw new Error("Сервер не вернул загруженный файл")
  }
  return uploaded
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { message?: string; type?: string }
    return data.message ?? `Ошибка загрузки (HTTP ${response.status})`
  } catch {
    return `Ошибка загрузки (HTTP ${response.status})`
  }
}
