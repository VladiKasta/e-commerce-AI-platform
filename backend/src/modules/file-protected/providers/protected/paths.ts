import path from "node:path"

/**
 * Резолверы путей и URL провайдера `file-protected` и маршрута скачивания
 * `GET /admin/downloads/:fileKey` (этап 8.7.2.2, решение №54 в
 * docs/PROGRESS.md; ADR — docs/catalog-import-export.md §15).
 *
 * ЕДИНЫЙ ИСТОЧНИК КОНФИГУРАЦИИ — корневой `.env` (AGENTS.md, принцип 5):
 * провайдер регистрируется в medusa-config.ts БЕЗ опций, поэтому эти
 * резолверы читают переменные окружения напрямую; тот же резолвер
 * использует маршрут скачивания — значения не могут разойтись. Опции
 * конструктора провайдера предназначены только для unit-тестов.
 *
 * Переменные (docs/configuration.md):
 * - `MEDUSA_PUBLIC_URL` — публичный адрес backend, база ссылок: публичные
 *   файлы `${MEDUSA_PUBLIC_URL}/static/<key>` (существующий формат URL
 *   изображений не меняется), приватные —
 *   `${MEDUSA_PUBLIC_URL}/admin/downloads/<key>`;
 * - `FILE_PRIVATE_DIR` — каталог приватных файлов ВНЕ web-root; пусто —
 *   `<cwd>/private` (в контейнере = `backend/private`, переживает
 *   пересоздание контейнера через bind-mount ./backend). Имя каталога по
 *   умолчанию совпадает с ожиданием dev-режима Medusa: watcher команды
 *   `medusa develop` игнорирует `static` и `private` (запись файла в
 *   любой другой каталог внутри ./backend перезапускает dev-сервер и
 *   замораживает выполняемые workflows импорта/экспорта).
 */

/** База URL по умолчанию — фактический default localfs («http://localhost:9000/static»). */
const DEFAULT_BACKEND_URL = "http://localhost:9000"

/** Приватный каталог по умолчанию — рядом со static, но вне web-root ядра. */
const DEFAULT_PRIVATE_DIR_NAME = "private"

interface EnvLike {
  MEDUSA_PUBLIC_URL?: string | undefined
  FILE_PRIVATE_DIR?: string | undefined
}

/** База публичного URL backend (без завершающего слэша, без суффикса /static). */
export function resolveBackendUrl(env: EnvLike = process.env): string {
  const raw = env.MEDUSA_PUBLIC_URL?.trim()
  if (!raw) return DEFAULT_BACKEND_URL
  return raw.replace(/\/+$/, "")
}

/**
 * Каталог публичных файлов. Жестко синхронизирован с ядром Medusa:
 * express-loader монтирует `/static` из `<baseDir>/static` без настройки
 * («Currently we don't allow configuration of static files»), поэтому
 * публичные файлы провайдера обязаны лежать ровно там.
 */
export function resolvePublicUploadDir(): string {
  return path.join(process.cwd(), "static")
}

/**
 * Каталог приватных файлов — ВНЕ web-root (`static/`), физическая
 * недоступность анониму даже при знании имени файла. Относительный
 * `FILE_PRIVATE_DIR` разрешается от cwd процесса (как и `static`).
 */
export function resolvePrivateUploadDir(env: EnvLike = process.env): string {
  const raw = env.FILE_PRIVATE_DIR?.trim()
  if (!raw) return path.join(process.cwd(), DEFAULT_PRIVATE_DIR_NAME)
  return path.resolve(raw)
}
