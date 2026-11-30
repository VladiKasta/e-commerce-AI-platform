import { createReadStream } from "node:fs"
import fs from "node:fs/promises"
import path from "node:path"
import type { Readable } from "node:stream"

import { resolvePrivateUploadDir } from "../../../modules/file-protected/providers/protected/paths"

/**
 * Чистая файловая логика маршрута `GET /admin/downloads/:fileKey`
 * (этап 8.7.2.2, решение №54 в docs/PROGRESS.md; маршрут —
 * `backend/src/api/admin/downloads/[fileKey]/route.ts`).
 *
 * Вынесена из обработчика для unit-тестов (функции не зависят от
 * HTTP-контекста Medusa). Проверяется СОБСТВЕННЫЙ код — стриминг самого
 * `fs` не тестируется (Test Our Code, Not Dependencies).
 *
 * Модель безопасности маршрута:
 * - обслуживаются ТОЛЬКО приватные файлы провайдера file-protected
 *   (ключи с префиксом `private-`, каталог — resolvePrivateUploadDir(),
 *   вне web-root); публичная static не доступна через маршрут вовсе;
 * - ключ — короткая строка без управляющих символов и разделителей
 *   каталогов; произвольные пути отвергаются до касания файловой системы;
 * - containment ДВУХ УРОВНЕЙ против path traversal: лексический резолв
 *   внутри приватного каталога и повторная проверка по `realpath` —
 *   symlink внутри каталога, указывающий наружу, НЕ проходит (symlink
 *   escape);
 * - несуществующий файл и отклоненный ключ неотличимы (единый 404) —
 *   перечисление/подтверждение существования имен недоступно.
 */

/** Префикс ключей приватных файлов (совместим с localfs, см. провайдер). */
export const PRIVATE_KEY_PREFIX = "private-"

const MAX_FILE_KEY_LENGTH = 512
const MAX_DOWNLOAD_FILENAME_LENGTH = 128

/**
 * Допустимый ключ скачивания: префикс приватного файла, без управляющих
 * символов (включая NUL) и без разделителей каталогов (ключи провайдера
 * плоские — `private-<ts>-<имя>`). fail-closed: все прочие ключи — 404.
 */
export function isValidPrivateKey(fileKey: string): boolean {
  if (
    typeof fileKey !== "string" ||
    fileKey.length === 0 ||
    fileKey.length > MAX_FILE_KEY_LENGTH ||
    !fileKey.startsWith(PRIVATE_KEY_PREFIX)
  ) {
    return false
  }
  if (/[\u0000-\u001F\u007F]/.test(fileKey)) return false
  if (fileKey.includes("/") || fileKey.includes("\\")) return false
  return true
}

/** Лексический containment: резолв внутри baseDir, без выхода вверх. */
function containedPath(baseDir: string, fileKey: string): string | null {
  const resolvedBase = path.resolve(baseDir)
  const resolved = path.resolve(resolvedBase, fileKey)
  const relative = path.relative(resolvedBase, resolved)
  if (
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    return null
  }
  return resolved
}

export interface ResolvedDownloadFile {
  /** Реальный абсолютный путь (после realpath — без symlinks). */
  realPath: string
  /** Размер в байтах (fs.stat по реальному пути). */
  size: number
}

/**
 * Полное разрешение приватного файла для скачивания: валидация ключа →
 * лексический containment → существование (stat следует symlinks) →
 * containment по realpath (symlink escape). Любое нарушение → null (404).
 */
export async function resolvePrivateDownloadFile(
  fileKey: string
): Promise<ResolvedDownloadFile | null> {
  if (!isValidPrivateKey(fileKey)) return null

  const baseDir = resolvePrivateUploadDir()
  const lexical = containedPath(baseDir, fileKey)
  if (lexical === null) return null

  let stats: Awaited<ReturnType<typeof fs.stat>>
  try {
    stats = await fs.stat(lexical)
  } catch {
    return null
  }
  if (!stats.isFile()) return null

  // Symlink escape: реальный путь файла обязан лежать внутри реального
  // пути приватного каталога.
  let realBase: string
  let realFile: string
  try {
    realBase = await fs.realpath(baseDir)
    realFile = await fs.realpath(lexical)
  } catch {
    return null
  }
  const relativeReal = path.relative(realBase, realFile)
  if (
    relativeReal === ".." ||
    relativeReal.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativeReal)
  ) {
    return null
  }

  return { realPath: realFile, size: stats.size }
}

/** Поток выдачи (стриминг, без буферизации файла в памяти). */
export function downloadStream(realPath: string): Readable {
  return createReadStream(realPath)
}

/**
 * Content-Type по расширению ключа (whitelist; прочее — поток байтов).
 * Отдаем приватный файл только типами, пригодными для CSV/JSON экспортов
 * и известных медиа; с `X-Content-Type-Options: nosniff` и `attachment`
 * octet-stream для неизвестных расширений инертен.
 */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  csv: "text/csv; charset=utf-8",
  json: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  svg: "image/svg+xml",
}

export function contentTypeForKey(fileKey: string): string {
  const ext = fileKey.split(".").pop()?.toLowerCase() ?? ""
  return CONTENT_TYPES[ext] ?? "application/octet-stream"
}

/**
 * Отображаемое имя файла из ключа: `private-<13 цифр>-` префикс
 * провайдера отбрасывается (`private-1796…-product-exports.csv` →
 * `product-exports.csv`); нераспознанный формат ключа используется как
 * есть (только для заголовка, не для файловой системы). Управляющие
 * символы и разделители путей исключены, длина ограничена.
 */
export function displayFilenameForKey(fileKey: string): string {
  const base = path.basename(fileKey)
  const generated = /^private-\d{13}-(.+)$/.exec(base)
  const name = generated?.[1] ?? base
  const sanitized = name
    .replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, "")
    .trim()
    .slice(0, MAX_DOWNLOAD_FILENAME_LENGTH)
  return sanitized.length > 0 ? sanitized : "download"
}

/**
 * `Content-Disposition: attachment` (RFC 6266/5987): ASCII-fallback
 * `filename` + UTF-8 `filename*` для национальных имен (кириллица).
 */
export function contentDispositionForKey(fileKey: string): string {
  const name = displayFilenameForKey(fileKey)
  const fallback = name.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "")
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`
}
