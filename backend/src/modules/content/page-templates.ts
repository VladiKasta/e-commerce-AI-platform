import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

/**
 * Единый реестр шаблонов информационных страниц (этап 7.9, решение №48
 * в docs/PROGRESS.md).
 *
 * Что это: СТАБИЛЬНЫЕ ИДЕНТИФИКАТОРЫ + метаданные для выбора
 * контент-менеджером. Содержание страницы (Markdown, SEO, медиа) и её
 * визуальное представление независимы: template — только строка-ссылка
 * на зарегистрированный шаблон.
 *
 * Что здесь НЕ хранится (сознательно): Vue-компоненты, HTML, пути к
 * файлам и URL — исполнимый код в БД и динамический импорт по
 * пользовательскому вводу исключены. Витрина (этап 10) сопоставляет
 * идентификаторы с компонентами ЯВНО в собственном коде; отсутствующий
 * в сборке шаблон заменяется на default (fallback без потери контента).
 *
 * Реестр — единственный источник идентификаторов: серверная валидация
 * записей (pageTemplateSchema), read-only Admin API
 * (GET /admin/content/page-templates) и Store DTO используют эти же id.
 * Расширение: добавьте запись в PAGE_TEMPLATES — без миграций БД и без
 * изменений Admin UI (список читается из API). Процедуры добавления и
 * безопасного удаления — docs/page-templates.md.
 *
 * Требования к конфигурации проверяются при загрузке модуля (fail-fast
 * старта backend): уникальные id в формате kebab-case, обязательный
 * default, непустые label и description.
 */

/** Идентификатор шаблона по умолчанию: обязательная запись реестра. */
export const DEFAULT_PAGE_TEMPLATE_ID = "default"

export interface PageTemplateEntry {
  /** Стабильный идентификатор kebab-case (совпадает с выбором в CMS и ключом сопоставления компонента витрины). */
  id: string
  /** Человекочитаемое название для Medusa Admin. */
  label: string
  /** Описание для контент-менеджера: когда выбирать этот шаблон. */
  description: string
}

/**
 * Стартовые шаблоны V1 (решение №48 п.6). Фактические Vue-компоненты
 * реализуются на этапе 10 — до этого готовые визуальные шаблоны не
 * заявляются; landing — вариант представления существующего контента,
 * не конструктор блоков.
 */
export const PAGE_TEMPLATES: readonly PageTemplateEntry[] = [
  {
    id: "default",
    label: "Стандартный",
    description:
      "Обычная информационная страница: заголовок, текст и изображения в контентной колонке. Подходит большинству страниц.",
  },
  {
    id: "sidebar",
    label: "С боковым меню",
    description:
      "Контентная колонка с боковым меню слева — удобно для длинных страниц с разделами (условия, инструкции, справка).",
  },
  {
    id: "full-width",
    label: "На всю ширину",
    description:
      "Контент занимает всю ширину страницы без ограничений колонки — для больших таблиц, галерей и выразительных макетов.",
  },
  {
    id: "landing",
    label: "Посадочная страница",
    description:
      "Акцент на первый экран: крупный заголовок и призывы к действию. Содержание страницы то же — меняется только представление.",
  },
] as const

/** Маска идентификатора: та же, что у slug контента (латиница kebab-case). */
const TEMPLATE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Проверка конфигурации реестра (чистая функция — unit-тестируется):
 * уникальность id, формат kebab-case, обязательный default, непустые
 * label и description.
 */
export function pageTemplateRegistryProblems(templates: readonly PageTemplateEntry[]): string[] {
  const problems: string[] = []
  if (templates.length === 0) {
    problems.push("реестр шаблонов пуст")
  }
  const seen = new Set<string>()
  for (const template of templates) {
    if (typeof template.id !== "string" || !TEMPLATE_ID_PATTERN.test(template.id)) {
      problems.push(`id шаблона ${JSON.stringify(template.id)} должен быть строкой kebab-case`)
      continue
    }
    if (seen.has(template.id)) {
      problems.push(`дубликат id шаблона "${template.id}"`)
    }
    seen.add(template.id)
    if (typeof template.label !== "string" || template.label.trim() === "") {
      problems.push(`шаблон "${template.id}": label обязателен и непуст`)
    }
    if (typeof template.description !== "string" || template.description.trim() === "") {
      problems.push(`шаблон "${template.id}": description обязателен и непуст`)
    }
  }
  if (!seen.has(DEFAULT_PAGE_TEMPLATE_ID)) {
    problems.push(`обязательный шаблон "${DEFAULT_PAGE_TEMPLATE_ID}" отсутствует`)
  }
  return problems
}

// Fail-fast при старте backend: некорректная конфигурация реестра —
// ошибка запуска, а не скрытая деградация в рантайме. MedusaError с
// INVALID_DATA: конфигурационная ошибка (до любого HTTP-контекста —
// бросается при загрузке модуля).
const startupProblems = pageTemplateRegistryProblems(PAGE_TEMPLATES)
if (startupProblems.length > 0) {
  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `[content] Некорректная конфигурация реестра шаблонов страниц: ${startupProblems.join("; ")}`
  )
}

/** Множество зарегистрированных идентификаторов (для O(1)-проверки). */
export const PAGE_TEMPLATE_IDS: ReadonlySet<string> = new Set(PAGE_TEMPLATES.map((t) => t.id))

/**
 * Серверная валидация значения template при записи (создание/обновление
 * страницы): только зарегистрированный идентификатор. null, пустая
 * строка, произвольные пути и URL отвергаются (не входят в реестр);
 * отсутствие поля означает default при создании и «не менять» при
 * обновлении (опциональность задается схемами страниц).
 */
export const pageTemplateSchema = z
  .string()
  .min(1, "template обязателен")
  .refine((value) => PAGE_TEMPLATE_IDS.has(value), {
    message: "template должен быть идентификатором зарегистрированного шаблона страницы",
  })
