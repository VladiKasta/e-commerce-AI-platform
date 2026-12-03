/**
 * Чистые помощники форм контента для Admin UI (этап 7.7).
 *
 * Без импортов (кроме типов MediaValue — структурно идентичного, импорт
 * type-only стирался бы, но для независимости модуля от React-кода тип
 * объявлен локально): модуль импортируется и компонентами админки, и
 * unit-тестами (storefront/tests/unit/content-admin-form.spec.ts).
 *
 * Здесь только преобразования данных: slug из названия (транслитерация
 * RU→kebab-case), вычисляемое состояние баннера (представление, не поле
 * БД), локальное время ↔ UTC для datetime-полей расписания, порядок
 * пунктов навигации, сериализация значений форм в тела Admin API.
 * Бизнес-правила НЕ дублируются: серверная валидация Content Module
 * (этап 7.5) остается источником истины, эти функции — только UX-слой.
 */

// ── Типы (структурно совместимы с компонентами media/seo, без импорта) ──────

export interface MediaLikeValue {
  fileId: string
  url: string
  alt: string
}

/**
 * SEO-форма: то же поле, что и в админке, наследует контракт contentSeoSchema 7.5.
 *
 * robots — boolean в контентных формах (7.7). `undefined` — третье
 * состояние «наследуется» ТОЛЬКО коммерческого режима (8.3): серверный
 * контракт различает отсутствие поля (наследование глобального правила)
 * и явное false (запрет); контентные формы undefined не производят.
 */
export interface SeoFormValue {
  metaTitle: string
  metaDescription: string
  h1: string
  canonicalUrl: string
  robotsIndex: boolean | undefined
  robotsFollow: boolean | undefined
  og: MediaLikeValue | null
}

/**
 * Значение коммерческой SEO-формы (этап 8.3): общие поля + SEO-текст
 * (Markdown, лимит 20 000 — серверный контракт 8.2) и его положение
 * относительно основного содержимого (отсутствие = "after").
 */
export interface CommerceSeoFormValue extends SeoFormValue {
  seoText: string
  seoTextPosition: "before" | "after"
}

/** Пустая коммерческая SEO-форма (нет индивидуальных значений). */
export const EMPTY_COMMERCE_SEO_FORM: CommerceSeoFormValue = {
  metaTitle: "",
  metaDescription: "",
  h1: "",
  canonicalUrl: "",
  robotsIndex: undefined,
  robotsFollow: undefined,
  og: null,
  seoText: "",
  seoTextPosition: "after",
}

/** JSON SEO на моделях Content Module (server contract: ogFileId + ogFileAlt). */
export interface SeoJson {
  metaTitle?: string
  metaDescription?: string
  h1?: string
  canonicalUrl?: string
  robotsIndex?: boolean
  robotsFollow?: boolean
  ogFileId?: string
  ogFileAlt?: string
}

export const EMPTY_SEO_FORM: SeoFormValue = {
  metaTitle: "",
  metaDescription: "",
  h1: "",
  canonicalUrl: "",
  robotsIndex: true,
  robotsFollow: true,
  og: null,
}

// ── Slug: предложение из названия ────────────────────────────────────────────

/** Транслитерация RU→EN для генерации slug из русского названия. */
const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z",
  и: "i", й: "j", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
}

/**
 * Предложение slug из названия: транслитерация кириллицы, kebab-case,
 * только строчные латиница/цифры/дефисы (маска сервера 7.5 —
 * ^[a-z0-9]+(?:-[a-z0-9]+)*$). Уникальность и зарезервированные имена
 * проверяет сервер; пустая строка — «предложить нечего».
 */
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .split("")
    .map((char) => TRANSLIT[char] ?? char)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128)
}

// ── Вычисляемое состояние баннера (представление, не поле БД) ───────────────

export type BannerComputedState = "active" | "scheduled" | "finished" | "disabled"

export const BANNER_STATE_LABELS: Record<BannerComputedState, string> = {
  active: "Активен сейчас",
  scheduled: "Запланирован",
  finished: "Завершен",
  disabled: "Отключен",
}

/**
 * Представление состояния баннера на момент now: отключен бьет расписание;
 * окно показа UTC включительно (та же семантика, что у серверного фильтра
 * Store API 7.5: starts_at ≤ now ≤ ends_at, null — не ограничено).
 */
export function computeBannerState(
  banner: { is_active: boolean; starts_at: string | null; ends_at: string | null },
  now: Date = new Date()
): BannerComputedState {
  if (!banner.is_active) {
    return "disabled"
  }
  const moment = now.getTime()
  if (banner.starts_at && Date.parse(banner.starts_at) > moment) {
    return "scheduled"
  }
  if (banner.ends_at && Date.parse(banner.ends_at) < moment) {
    return "finished"
  }
  return "active"
}

// ── Даты: локальное время формы ↔ UTC (ISO) ─────────────────────────────────

/** ISO UTC → значение input[type=datetime-local] в локальном времени. */
export function utcToLocalInput(iso: string | null | undefined): string {
  if (!iso) {
    return ""
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ""
  }
  const pad = (value: number): string => String(value).padStart(2, "0")
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  )
}

/** Значение input[type=datetime-local] → ISO UTC; пустая строка → null. */
export function localInputToUtc(value: string): string | null {
  if (!value) {
    return null
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  return date.toISOString()
}

/** Отображение даты для чтения (локальное время администратора). */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return "—"
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return "—"
  }
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date)
}

/** Подпись часового пояса администратора для полей расписания. */
export function localTimeZoneLabel(): string {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  const offsetMinutes = -new Date().getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? "+" : "−"
  const hours = String(Math.floor(Math.abs(offsetMinutes) / 60)).padStart(2, "0")
  const minutes = String(Math.abs(offsetMinutes) % 60).padStart(2, "0")
  return `UTC${sign}${hours}:${minutes} (${timeZone})`
}

// ── Навигация: дерево и порядок ─────────────────────────────────────────────

export interface NavigationLikeItem {
  id: string
  parent_id: string | null
  sort_order: number
}

export interface NavigationTreeNode<Item extends NavigationLikeItem> {
  item: Item
  children: NavigationTreeNode<Item>[]
}

/**
 * Дерево навигации из плоского списка: корневые пункты (parent_id = null)
 * с детьми; сортировка каждого уровня (sort_order, id) — та же
 * детерминированная, что у сервера.
 */
export function buildNavigationTree<Item extends NavigationLikeItem>(
  items: Item[]
): NavigationTreeNode<Item>[] {
  const byId = new Map<string, NavigationTreeNode<Item>>()
  for (const item of items) {
    byId.set(item.id, { item, children: [] })
  }
  const roots: NavigationTreeNode<Item>[] = []
  for (const node of byId.values()) {
    const parent = node.item.parent_id ? byId.get(node.item.parent_id) : undefined
    if (parent && parent !== node) {
      parent.children.push(node)
    } else {
      roots.push(node)
    }
  }
  const sortNodes = (nodes: NavigationTreeNode<Item>[]): void => {
    nodes.sort((a, b) => a.item.sort_order - b.item.sort_order || a.item.id.localeCompare(b.item.id))
    for (const node of nodes) {
      sortNodes(node.children)
    }
  }
  sortNodes(roots)
  return roots
}

/**
 * План изменения порядка после перемещения пункта внутри группы соседей
 * (вверх/вниз): соседям назначаются ровные позиции 10, 20, 30…, выбранный
 * пункт меняется местами с соседним; возвращаются ТОЛЬКО изменившиеся
 * назначения {index → sort_order} (минимум запросов к Admin API).
 * Границы: выход за пределы списка — null (перемещать некуда).
 */
export function planSiblingMove(
  sortOrderList: number[],
  movedIndex: number,
  direction: "up" | "down"
): Array<{ index: number; order: number }> | null {
  const target = direction === "up" ? movedIndex - 1 : movedIndex + 1
  if (movedIndex < 0 || movedIndex >= sortOrderList.length || target < 0 || target >= sortOrderList.length) {
    return null
  }
  const normalized = sortOrderList.map((_, index) => (index + 1) * 10)
  const temp = normalized[movedIndex]
  normalized[movedIndex] = normalized[target]
  normalized[target] = temp
  const plan: Array<{ index: number; order: number }> = []
  for (const [index, order] of normalized.entries()) {
    if (order !== sortOrderList[index]) {
      plan.push({ index, order })
    }
  }
  return plan
}

// ── Сериализация значений форм в тела Admin API ─────────────────────────────

/**
 * Медиа-пара MediaField → {fileKey, altKey} тела запроса.
 * - значение задано → {fileKey: id, altKey: alt};
 * - значение очищено: обновление → явные null («убрать», контракт 7.7),
 *   создание → поля не включаются вовсе.
 */
export function mediaPairPatch(
  value: MediaLikeValue | null,
  keys: { fileKey: string; altKey: string },
  mode: "create" | "update"
): Record<string, string | null> {
  if (value !== null) {
    return { [keys.fileKey]: value.fileId, [keys.altKey]: value.alt.trim() }
  }
  if (mode === "update") {
    return { [keys.fileKey]: null, [keys.altKey]: null }
  }
  return {}
}

/** Строка формы → строка тела: trim; пустая → undefined (поле не включается). */
export function trimmedOrUndefined(value: string): string | undefined {
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

/** SEO-форма → JSON SEO (контракт contentSeoSchema 7.5); {} — SEO нет. */
export function seoFromForm(value: SeoFormValue): SeoJson {
  const result: SeoJson = {}
  const metaTitle = trimmedOrUndefined(value.metaTitle)
  if (metaTitle !== undefined) {
    result.metaTitle = metaTitle
  }
  const metaDescription = trimmedOrUndefined(value.metaDescription)
  if (metaDescription !== undefined) {
    result.metaDescription = metaDescription
  }
  const h1 = trimmedOrUndefined(value.h1)
  if (h1 !== undefined) {
    result.h1 = h1
  }
  const canonicalUrl = trimmedOrUndefined(value.canonicalUrl)
  if (canonicalUrl !== undefined) {
    result.canonicalUrl = canonicalUrl
  }
  // Булевы robots всегда явные в контентных формах: значения по умолчанию
  // (true) сохраняются как отсутствующие — проекция Store API трактует
  // их одинаково. undefined (коммерческое «наследуется») сюда не попадает
  // (контентные формы производят только boolean); проверка === false
  // сохраняет контентную семантику точно.
  if (value.robotsIndex === false) {
    result.robotsIndex = false
  }
  if (value.robotsFollow === false) {
    result.robotsFollow = false
  }
  if (value.og !== null) {
    result.ogFileId = value.og.fileId
    result.ogFileAlt = value.og.alt.trim()
  }
  return result
}

/** JSON SEO модели → значение SEO-формы (URL OG-изображения резолвит вызывающий). */
export function seoToForm(
  seo: SeoJson | null | undefined,
  ogUrl?: string
): SeoFormValue {
  return {
    metaTitle: seo?.metaTitle ?? "",
    metaDescription: seo?.metaDescription ?? "",
    h1: seo?.h1 ?? "",
    canonicalUrl: seo?.canonicalUrl ?? "",
    robotsIndex: seo?.robotsIndex !== false,
    robotsFollow: seo?.robotsFollow !== false,
    og:
      seo?.ogFileId && seo.ogFileAlt
        ? { fileId: seo.ogFileId, url: ogUrl ?? "", alt: seo.ogFileAlt }
        : null,
  }
}

// ── Формы материалов: страницы и новости ─────────────────────────────────────

/** Общая часть формы страницы/новости. */
export interface MaterialFormState {
  formSlugs?: string[]
  title: string
  slug: string
  body: string
  /** Редакционная дата (input datetime-local, локальное время). */
  publishedAt: string
  seo: SeoFormValue
}

export interface NewsFormState extends MaterialFormState {
  excerpt: string
  /** id категории; "" — без категории. */
  categoryId: string
  cover: MediaLikeValue | null
}

/**
 * Форма страницы (7.9): + шаблон отображения. Идентификатор реестра
 * (page-templates.ts); "" — реестр еще не загружен (на создании
 * поле не отправляется — сервер применяет default).
 */
export interface PageFormState extends MaterialFormState {
  template: string
}

/** Признак «шаблон страницы недоступен в реестре» (удален разработчиком). */
export function isUnavailablePageTemplate(
  template: string,
  registeredIds: ReadonlySet<string> | readonly string[]
): boolean {
  if (template === "") {
    return false
  }
  const known = registeredIds instanceof Set ? registeredIds : new Set(registeredIds)
  return !known.has(template)
}

/**
 * Тело создания/обновления страницы: общая часть + template.
 *
 * Семантика template (7.9):
 * - создание (`originalTemplate` не задан): отправляется явный выбор
 *   (пустая строка — реестр не загрузился — не отправляется вовсе,
 *   сервер применяет default);
 * - обновление: template отправляется ТОЛЬКО при изменении от исходного
 *   значения. Неизменный идентификатор (включая шаблон, удаленный из
 *   реестра) не отправляется — сервер сохраняет текущее значение, и
 *   правка остальных полей страницы остается возможной; явная смена
 *   всегда проходит серверную валидацию реестра.
 */
export function pageBody(
  form: PageFormState,
  isPublished: boolean,
  originalTemplate?: string
): Record<string, unknown> {
  const body = materialBaseBody(form, isPublished)
  const changed =
    originalTemplate === undefined
      ? form.template !== ""
      : form.template !== originalTemplate
  if (changed && form.template !== "") {
    body.template = form.template
  }
  return body
}

/**
 * Тело создания/обновления материала (страницы/новости, общая часть).
 * published_at отправляется ТОЛЬКО явным значением и только для черновиков:
 * у опубликованного материала дата первой публикации неизменна (семантика
 * сервера), пустое поле даты ничего не сбрасывает (снятие с публикации
 * сохраняет дату).
 */
export function materialBaseBody(
  form: MaterialFormState,
  isPublished: boolean
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    slug: form.slug.trim(),
    title: form.title.trim(),
    body: form.body,
    seo: seoFromForm(form.seo),
  }
  if (form.formSlugs !== undefined) body.form_slugs = form.formSlugs
  if (!isPublished) {
    const publishedAt = localInputToUtc(form.publishedAt)
    if (publishedAt !== null) {
      body.published_at = publishedAt
    }
  }
  return body
}

/** Новостная часть тела создания (excerpt/category/cover). */
export function newsExtrasCreateBody(form: NewsFormState): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  const excerpt = trimmedOrUndefined(form.excerpt)
  if (excerpt !== undefined) {
    body.excerpt = excerpt
  }
  if (form.categoryId !== "") {
    body.category_id = form.categoryId
  }
  Object.assign(body, mediaPairPatch(form.cover, { fileKey: "cover_file_id", altKey: "cover_alt" }, "create"))
  return body
}

/**
 * Новостная часть тела обновления: пустой анонс и категория — явный null
 * («очистить»), обложка — пара file_id+alt или null-пара.
 */
export function newsExtrasUpdateBody(form: NewsFormState): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  const excerpt = trimmedOrUndefined(form.excerpt)
  body.excerpt = excerpt !== undefined ? excerpt : null
  body.category_id = form.categoryId !== "" ? form.categoryId : null
  Object.assign(body, mediaPairPatch(form.cover, { fileKey: "cover_file_id", altKey: "cover_alt" }, "update"))
  return body
}

// ── Форма баннера ────────────────────────────────────────────────────────────

export interface BannerFormState {
  title: string
  slug: string
  /** Desktop-изображение — обязательное. */
  image: MediaLikeValue | null
  mobileImage: MediaLikeValue | null
  text: string
  linkUrl: string
  linkLabel: string
  placement: string
  sortOrder: string
  /** Расписание (input datetime-local, локальное время). */
  startsAt: string
  endsAt: string
  isActive: boolean
}

/** Числовое поле формы → целое (некорректное/пустое → fallback). */
function intOr(value: string, fallback: number): number {
  const parsed = Number.parseInt(value, 10)
  return Number.isNaN(parsed) ? fallback : parsed
}

function bannerSchedule(form: BannerFormState, mode: "create" | "update"): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  const startsAt = localInputToUtc(form.startsAt)
  const endsAt = localInputToUtc(form.endsAt)
  body.starts_at = startsAt !== null ? startsAt : mode === "update" ? null : undefined
  body.ends_at = endsAt !== null ? endsAt : mode === "update" ? null : undefined
  return body
}

/** Тело создания баннера (контракт createBannerSchema 7.5). */
export function bannerCreateBody(form: BannerFormState): Record<string, unknown> {
  const body: Record<string, unknown> = {
    slug: form.slug.trim(),
    placement: form.placement,
    sort_order: intOr(form.sortOrder, 0),
    is_active: form.isActive,
  }
  const title = trimmedOrUndefined(form.title)
  if (title !== undefined) {
    body.title = title
  }
  const text = trimmedOrUndefined(form.text)
  if (text !== undefined) {
    body.text = text
  }
  const linkUrl = trimmedOrUndefined(form.linkUrl)
  if (linkUrl !== undefined) {
    body.link_url = linkUrl
  }
  const linkLabel = trimmedOrUndefined(form.linkLabel)
  if (linkLabel !== undefined) {
    body.link_label = linkLabel
  }
  if (form.image !== null) {
    body.image_file_id = form.image.fileId
    body.image_alt = form.image.alt.trim()
  }
  Object.assign(
    body,
    mediaPairPatch(form.mobileImage, { fileKey: "mobile_image_file_id", altKey: "mobile_image_alt" }, "create")
  )
  Object.assign(body, bannerSchedule(form, "create"))
  return body
}

/**
 * Тело обновления баннера: очищенные опциональные поля — явный null
 * («убрать значение», контракт 7.7). Основное изображение обязательно —
 * его очищенность отсекает клиентская проверка формы.
 */
export function bannerUpdateBody(form: BannerFormState): Record<string, unknown> {
  const body: Record<string, unknown> = {
    slug: form.slug.trim(),
    placement: form.placement,
    sort_order: intOr(form.sortOrder, 0),
    is_active: form.isActive,
  }
  const title = trimmedOrUndefined(form.title)
  body.title = title !== undefined ? title : null
  const text = trimmedOrUndefined(form.text)
  body.text = text !== undefined ? text : null
  const linkUrl = trimmedOrUndefined(form.linkUrl)
  body.link_url = linkUrl !== undefined ? linkUrl : null
  const linkLabel = trimmedOrUndefined(form.linkLabel)
  body.link_label = linkLabel !== undefined ? linkLabel : null
  if (form.image !== null) {
    body.image_file_id = form.image.fileId
    body.image_alt = form.image.alt.trim()
  }
  Object.assign(
    body,
    mediaPairPatch(form.mobileImage, { fileKey: "mobile_image_file_id", altKey: "mobile_image_alt" }, "update")
  )
  Object.assign(body, bannerSchedule(form, "update"))
  return body
}

// ── Форма главной страницы (singleton) ───────────────────────────────────────

export interface HomeHeroFormState {
  title: string
  subtitle: string
  image: MediaLikeValue | null
  ctaUrl: string
  ctaLabel: string
}

export const EMPTY_HERO: HomeHeroFormState = {
  title: "",
  subtitle: "",
  image: null,
  ctaUrl: "",
  ctaLabel: "",
}

export interface HomeBlockFormState {
  uid: string
  type: "text" | "image" | "link"
  heading: string
  text: string
  image: MediaLikeValue | null
  url: string
  caption: string
  label: string
  note: string
}

/** Hero-форма → JSON модели (homeHeroSchema 7.5; пустое → {}). */
export function heroBody(hero: HomeHeroFormState): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  const title = trimmedOrUndefined(hero.title)
  if (title !== undefined) {
    body.title = title
  }
  const subtitle = trimmedOrUndefined(hero.subtitle)
  if (subtitle !== undefined) {
    body.subtitle = subtitle
  }
  if (hero.image !== null) {
    body.imageFileId = hero.image.fileId
    body.imageAlt = hero.image.alt.trim()
  }
  const ctaUrl = trimmedOrUndefined(hero.ctaUrl)
  if (ctaUrl !== undefined) {
    body.ctaUrl = ctaUrl
  }
  const ctaLabel = trimmedOrUndefined(hero.ctaLabel)
  if (ctaLabel !== undefined) {
    body.ctaLabel = ctaLabel
  }
  return body
}

/** Блоки формы → JSON массив (homeBlockSchema 7.5). */
export function blocksBody(blocks: HomeBlockFormState[]): Array<Record<string, unknown>> {
  return blocks.map((block) => {
    if (block.type === "text") {
      const textBody: Record<string, unknown> = { type: "text", text: block.text }
      const heading = trimmedOrUndefined(block.heading)
      if (heading !== undefined) {
        textBody.heading = heading
      }
      return textBody
    }
    if (block.type === "image") {
      const imageBody: Record<string, unknown> = {
        type: "image",
        imageFileId: block.image?.fileId ?? "",
        imageAlt: block.image?.alt.trim() ?? "",
      }
      const url = trimmedOrUndefined(block.url)
      if (url !== undefined) {
        imageBody.url = url
      }
      const caption = trimmedOrUndefined(block.caption)
      if (caption !== undefined) {
        imageBody.caption = caption
      }
      return imageBody
    }
    const linkBody: Record<string, unknown> = {
      type: "link",
      label: block.label.trim(),
      url: block.url.trim(),
    }
    const note = trimmedOrUndefined(block.note)
    if (note !== undefined) {
      linkBody.note = note
    }
    return linkBody
  })
}

/** Перестановка элемента списка (блоки главной): вверх/вниз. */
export function moveArrayItem<T>(list: T[], index: number, direction: "up" | "down"): T[] {
  const target = direction === "up" ? index - 1 : index + 1
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) {
    return list
  }
  const copy = [...list]
  const temp = copy[index]
  copy[index] = copy[target]
  copy[target] = temp
  return copy
}

// ── Форма настроек сайта (singleton) ────────────────────────────────────────

export interface SiteSocialFormRow {
  platform: string
  url: string
}

export interface SiteSettingsFormState {
  logo: MediaLikeValue | null
  favicon: MediaLikeValue | null
  phone: string
  email: string
  address: string
  hours: string
  socials: SiteSocialFormRow[]
  legalName: string
  legalAddress: string
  inn: string
  legalNote: string
  seoTitleTemplate: string
  seoDescription: string
  seoOg: MediaLikeValue | null
}

export const EMPTY_SITE_SETTINGS: SiteSettingsFormState = {
  logo: null,
  favicon: null,
  phone: "",
  email: "",
  address: "",
  hours: "",
  socials: [],
  legalName: "",
  legalAddress: "",
  inn: "",
  legalNote: "",
  seoTitleTemplate: "",
  seoDescription: "",
  seoOg: null,
}

/**
 * Форма настроек → тело upsert (siteSettingsSchema 7.5 + null-очистка 7.7):
 * медиа и график — null при пустых значениях; JSON-поля (contacts/legal/seo)
 * заменяются целиком, поэтому «очистить ключ» = не включать его.
 */
export function siteSettingsBody(form: SiteSettingsFormState): Record<string, unknown> {
  const body: Record<string, unknown> = {
    ...mediaPairPatch(form.logo, { fileKey: "logo_file_id", altKey: "logo_alt" }, "update"),
    ...mediaPairPatch(form.favicon, { fileKey: "favicon_file_id", altKey: "favicon_alt" }, "update"),
  }

  const contacts: Record<string, string> = {}
  const phone = trimmedOrUndefined(form.phone)
  if (phone !== undefined) {
    contacts.phone = phone
  }
  const email = trimmedOrUndefined(form.email)
  if (email !== undefined) {
    contacts.email = email
  }
  const address = trimmedOrUndefined(form.address)
  if (address !== undefined) {
    contacts.address = address
  }
  body.contacts = contacts

  const hours = trimmedOrUndefined(form.hours)
  body.hours = hours !== undefined ? hours : null

  body.socials = form.socials
    .map((row) => ({ platform: row.platform.trim(), url: row.url.trim() }))
    .filter((row) => row.platform.length > 0 && row.url.length > 0)

  const legal: Record<string, string> = {}
  const legalName = trimmedOrUndefined(form.legalName)
  if (legalName !== undefined) {
    legal.legalName = legalName
  }
  const legalAddress = trimmedOrUndefined(form.legalAddress)
  if (legalAddress !== undefined) {
    legal.legalAddress = legalAddress
  }
  const inn = trimmedOrUndefined(form.inn)
  if (inn !== undefined) {
    legal.inn = inn
  }
  const legalNote = trimmedOrUndefined(form.legalNote)
  if (legalNote !== undefined) {
    legal.note = legalNote
  }
  body.legal = legal

  const seo: Record<string, unknown> = {}
  const seoTitleTemplate = trimmedOrUndefined(form.seoTitleTemplate)
  if (seoTitleTemplate !== undefined) {
    seo.metaTitleTemplate = seoTitleTemplate
  }
  const seoDescription = trimmedOrUndefined(form.seoDescription)
  if (seoDescription !== undefined) {
    seo.metaDescription = seoDescription
  }
  if (form.seoOg !== null) {
    seo.ogFileId = form.seoOg.fileId
    seo.ogFileAlt = form.seoOg.alt.trim()
  }
  body.seo = seo

  return body
}

export function storefrontContentUrl(base: string | undefined, type: 'page' | 'news', slug: string): string | null {
  if (!base) return null
  try {
    const url = new URL(base)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    url.pathname = `${url.pathname.replace(/\/$/, '')}/${type === 'news' ? 'news/' : ''}${encodeURIComponent(slug)}`
    url.search = ''; url.hash = ''
    return url.href
  } catch { return null }
}
