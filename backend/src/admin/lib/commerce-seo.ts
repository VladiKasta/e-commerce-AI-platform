/**
 * Чистые преобразования коммерческого SEO (`metadata.seo` товаров,
 * категорий, коллекций) для Admin-виджетов этапа 8.3.
 *
 * Модуль импортируется и компонентами админки, и unit-тестами
 * (storefront/tests/unit/commerce-seo-form.spec.ts) — только данные,
 * без React. Серверный контракт — commerceSeoSchema 8.2 (решение №49);
 * бизнес-правила НЕ дублируются: функции — UX-слой над merge-семантикой
 * ядра (seo заменяется целиком, чужие ключи metadata сохраняются).
 *
 * Семантика сохранения (docs/seo.md §5.1):
 * - объект seo в патче — атомарная замена: очищенное поле исключается
 *   из нового объекта (а не пишется пустой строкой/null);
 * - полная очистка блока — спец-значение `{ seo: "" }` (удаление ключа);
 * - `metadata: null`/`{}` виджетом НЕ отправляются (они стирают всю
 *   колонку — риск Р1 в docs/seo.md §14);
 * - robots: три состояния — отсутствие (наследование глобального
 *   правила) ≠ явное true ≠ явное false (8.3 §6).
 *
 * Устаревшие данные (до 8.2 штатные Admin API сохраняли произвольные
 * metadata.seo): разбор НИКОГДА не бросает и не удаляет данные —
 * некорректные части пропускаются с понятными предупреждениями,
 * фактическое исправление происходит только при явном сохранении.
 */

import {
  EMPTY_COMMERCE_SEO_FORM,
  trimmedOrUndefined,
  type CommerceSeoFormValue,
  type MediaLikeValue,
} from "./content-form-utils"

/** Пустая коммерческая SEO-форма (переиспользуется виджетами и тестами). */
export { EMPTY_COMMERCE_SEO_FORM }

// ── Разбор metadata.seo → форма (устойчив к устаревшим данным) ──────────────

export interface CommerceSeoParseResult {
  form: CommerceSeoFormValue
  /** Ссылка на OG-файл присутствует в metadata (сам файл может отсутствовать). */
  hasOgFile: boolean
  /** Предупреждения о некорректных/устаревших данных (для Alert в форме). */
  warnings: string[]
}

/**
 * Серверный лимит SEO-текста (commerceSeoSchema 8.2): 20 000 символов.
 * Дублировать в бандл админки серверный модуль нельзя — значение
 * синхронизировано с backend/src/modules/content/utils/validation.ts.
 */
export const SEO_TEXT_LIMIT = 20_000

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)

/** Известные поля серверного контракта commerceSeoSchema (8.2). */
const KNOWN_SEO_FIELDS = new Set([
  "metaTitle",
  "metaDescription",
  "h1",
  "canonicalUrl",
  "robotsIndex",
  "robotsFollow",
  "ogFileId",
  "ogFileAlt",
  "seoText",
  "seoTextPosition",
])

/**
 * metadata сущности → значение коммерческой SEO-формы.
 *
 * @param metadata  сырой `metadata` сущности (unknown — произвольный JSON);
 * @param ogMedia   резолвнутая пара OG-файла ({fileId, url, alt} | null);
 *                  резолвит вызывающий (GET /admin/uploads/:id), null —
 *                  файл не найден/пара не полная.
 *
 * Устаревшие формы (seo-строка, неизвестные поля, неверные типы) не
 * падают: поля пропускаются, формируются предупреждения; данные в БД
 * не изменяются до явного сохранения.
 */
export function commerceSeoToForm(
  metadata: unknown,
  ogMedia: MediaLikeValue | null = null
): CommerceSeoParseResult {
  const warnings: string[] = []
  if (!isRecord(metadata) || metadata.seo === undefined || metadata.seo === null) {
    // Нет metadata / нет ключа seo / явная очистка (null — валидное
    // состояние контракта 8.2) — форма пустая, без предупреждений.
    return { form: { ...EMPTY_COMMERCE_SEO_FORM }, hasOgFile: false, warnings }
  }

  const seo = metadata.seo
  if (!isRecord(seo)) {
    warnings.push(
      `metadata.seo имеет некорректный тип (${Array.isArray(seo) ? "массив" : typeof seo}). ` +
        "До этапа 8.2 сервер не валидировал форму SEO. Сохранение заменит весь SEO-блок валидными данными."
    )
    return { form: { ...EMPTY_COMMERCE_SEO_FORM }, hasOgFile: false, warnings }
  }

  const unknownFields = Object.keys(seo).filter((key) => !KNOWN_SEO_FIELDS.has(key))
  if (unknownFields.length > 0) {
    warnings.push(
      `Неизвестные SEO-поля (${unknownFields.join(", ")}) не поддерживаются контрактом. ` +
        "Сохранение заменит весь SEO-блок — эти поля будут удалены."
    )
  }

  const form: CommerceSeoFormValue = { ...EMPTY_COMMERCE_SEO_FORM }

  const strings: Array<[keyof Pick<CommerceSeoFormValue, "metaTitle" | "metaDescription" | "h1" | "canonicalUrl">, string]> = [
    ["metaTitle", "metaTitle"],
    ["metaDescription", "metaDescription"],
    ["h1", "h1"],
    ["canonicalUrl", "canonicalUrl"],
  ]
  for (const [formKey, seoKey] of strings) {
    const value = seo[seoKey]
    if (value === undefined) {
      continue
    }
    if (typeof value !== "string") {
      warnings.push(`Поле ${seoKey} имеет неверный тип (${typeof value}) — значение не показано.`)
      continue
    }
    form[formKey] = value
  }

  const booleans: Array<[keyof Pick<CommerceSeoFormValue, "robotsIndex" | "robotsFollow">, string]> = [
    ["robotsIndex", "robotsIndex"],
    ["robotsFollow", "robotsFollow"],
  ]
  for (const [formKey, seoKey] of booleans) {
    const value = seo[seoKey]
    if (value === undefined) {
      continue
    }
    if (typeof value !== "boolean") {
      warnings.push(`Поле ${seoKey} имеет неверный тип (${typeof value}) — трактуется как «наследуется».`)
      continue
    }
    form[formKey] = value
  }

  // OG-пара: серверный контракт требует задавать вместе; устаревшие
  // половинчатые ссылки показываются предупреждением и не редактируются.
  const ogFileId = seo.ogFileId
  const ogFileAlt = seo.ogFileAlt
  const hasPair =
    typeof ogFileId === "string" && ogFileId.length > 0 &&
    typeof ogFileAlt === "string" && ogFileAlt.length > 0
  if (hasPair && ogMedia !== null) {
    form.og = ogMedia
  } else if (hasPair) {
    warnings.push(
      "OG-файл не найден в File Module (удален мимо админки) — при сохранении ссылка будет удалена."
    )
  } else if (ogFileId !== undefined || ogFileAlt !== undefined) {
    warnings.push(
      "OG-изображение: file_id и alt должны задаваться вместе — неполная ссылка будет удалена при сохранении."
    )
  }
  const hasOgFile = ogFileId !== undefined && ogFileId !== null

  const seoText = seo.seoText
  if (seoText !== undefined) {
    if (typeof seoText !== "string") {
      warnings.push(`Поле seoText имеет неверный тип (${typeof seoText}) — текст не показан.`)
    } else {
      form.seoText = seoText
    }
  }

  const position = seo.seoTextPosition
  if (position !== undefined) {
    if (position !== "before" && position !== "after") {
      warnings.push(
        `Поле seoTextPosition имеет неверное значение (${String(position)}) — трактуется как «после содержимого».`
      )
    } else {
      form.seoTextPosition = position
    }
  }

  return { form, hasOgFile, warnings }
}

/**
 * OG-пара из сырого metadata (для резолва URL файла перед открытием
 * формы: GET /admin/uploads/:id — тот же механизм, что у контента 7.7).
 * Неполная/некорректная пара → null-компоненты (form обработает и
 * предупредит).
 */
export function commerceSeoOgPair(
  metadata: unknown
): { fileId: string | null; alt: string | null } {
  const seo = isRecord(metadata) && isRecord(metadata.seo) ? metadata.seo : null
  const fileId = typeof seo?.ogFileId === "string" ? seo.ogFileId : null
  const alt = typeof seo?.ogFileAlt === "string" ? seo.ogFileAlt : null
  return { fileId, alt }
}

// ── Форма → payload сохранения ──────────────────────────────────────────────

/**
 * Форма → объект `seo` для атомарной замены. Значения по умолчанию не
 * пишутся (отсутствие = наследование/after — семантика серверного
 * контракта): явное true у robots СОХРАЯНЕТСЯ как true (отличимо от
 * отсутствия), false — как false (не превращается в отсутствие).
 * Очищенное поле исключается из объекта (а не пишется пустым).
 */
export function commerceSeoObject(form: CommerceSeoFormValue): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  const metaTitle = trimmedOrUndefined(form.metaTitle)
  if (metaTitle !== undefined) {
    result.metaTitle = metaTitle
  }
  const metaDescription = trimmedOrUndefined(form.metaDescription)
  if (metaDescription !== undefined) {
    result.metaDescription = metaDescription
  }
  const h1 = trimmedOrUndefined(form.h1)
  if (h1 !== undefined) {
    result.h1 = h1
  }
  const canonicalUrl = trimmedOrUndefined(form.canonicalUrl)
  if (canonicalUrl !== undefined) {
    result.canonicalUrl = canonicalUrl
  }
  // Robots — три состояния: undefined (наследуется) → поле не пишется;
  // true/false — явные значения пишутся как есть (false ≠ отсутствие).
  if (form.robotsIndex !== undefined) {
    result.robotsIndex = form.robotsIndex
  }
  if (form.robotsFollow !== undefined) {
    result.robotsFollow = form.robotsFollow
  }
  if (form.og !== null) {
    result.ogFileId = form.og.fileId
    result.ogFileAlt = form.og.alt.trim()
  }
  const seoText = form.seoText.trim()
  if (seoText.length > 0) {
    result.seoText = seoText
  }
  if (form.seoTextPosition === "before") {
    result.seoTextPosition = "before"
  }
  return result
}

/** Признак «форма пуста» — сохранение будет полной очисткой SEO-блока. */
export function isCommerceSeoEmpty(form: CommerceSeoFormValue): boolean {
  return Object.keys(commerceSeoObject(form)).length === 0
}

/**
 * Патч для штатного update-маршрута: ТОЛЬКО ключ seo внутри metadata.
 * Полная очистка — спец-значение `""` (удаление ключа merge-семантикой
 * ядра); никогда `metadata: null`/`{}` (они стирают всю колонку).
 */
export function commerceSeoMetadataPatch(
  form: CommerceSeoFormValue
): { metadata: { seo: Record<string, unknown> | "" } } {
  const seo = commerceSeoObject(form)
  return { metadata: { seo: Object.keys(seo).length > 0 ? seo : "" } }
}

// ── Конкурентное редактирование (минимальная защита, 8.3 §11) ─────────────

/**
 * Канонический снимок сырого `metadata.seo` (ключи отсортированы
 * рекурсивно): сравнение снимка на момент открытия формы с актуальным
 * значением перед сохранением. Отсутствие ключа и явный null —
 * одинаковое состояние «SEO-блока нет». НЕ атомарный optimistic
 * locking (документировано в docs/seo.md): окно гонки закрывается
 * только на время самого запроса.
 */
export function commerceSeoSnapshot(metadata: unknown): string {
  const seo = isRecord(metadata) ? metadata.seo : undefined
  return canonicalJson(seo)
}

function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) {
    return "null"
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`
  }
  if (typeof value === "object") {
    const keys = Object.keys(value as Record<string, unknown>).sort()
    const body = keys
      .map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`)
      .join(",")
    return `{${body}}`
  }
  return JSON.stringify(value)
}

// ── Черновик формы ──────────────────────────────────────────────────────────

/**
 * Изменилась ли форма относительно разобранного исходного значения
 * (индикатор «есть несохраненные изменения»). Сравниваются канонические
 * представления сохраняемых полей, поэтому переключение robots
 * «наследуется» ↔ явное true распознается как изменение.
 */
export function isCommerceSeoDirty(
  initial: CommerceSeoFormValue,
  current: CommerceSeoFormValue
): boolean {
  return JSON.stringify(commerceSeoObject(initial)) !== JSON.stringify(commerceSeoObject(current))
}
