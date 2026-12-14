import type { NotificationTypes } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

/**
 * Реестр email-шаблонов SMTP-провайдера (этап 5.2.3).
 *
 * Контракт: подписчики передают логическое имя шаблона (template) и данные
 * (data); провайдер рендерит тему, HTML и plain text. Русский язык —
 * по умолчанию; название магазина и адрес витрины приходят из корневого .env
 * (STORE_NAME, NUXT_PUBLIC_SITE_URL) через опции провайдера — жестко заданного
 * домена нет.
 *
 * Переопределение шаблона или добавление нового (например, «заказ оформлен»):
 * измените/добавьте функцию в TEMPLATES и поместите имя в TEMPLATE_NAMES —
 * подписчики и инфраструктура не меняются (см. docs/notifications.md).
 * Визуальный редактор шаблонов сознательно не реализуется.
 */

/** Контекст рендера из опций провайдера (medusa-config.ts ← .env). */
export type TemplateRenderContext = {
  store_name: string
  site_url: string
  admin_url?: string
}

export type RenderedEmail = {
  subject: string
  text: string
  html: string
}

type TemplateData = Record<string, unknown>

/** Экранирование пользовательских данных в HTML (XSS/разрыв разметки). */
function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function str(data: TemplateData, key: string): string {
  const value = data[key]
  if (typeof value !== "string" || value === "") {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Шаблону не хватает данных: "${key}"`
    )
  }
  return value
}

/** Ссылка с токеном: токен экранируется для URL, URL — для HTML-атрибута. */
function link(siteUrl: string, path: string, params: Array<[string, string]>): string {
  const query = params
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&")
  return `${siteUrl.replace(/\/$/, "")}${path}?${query}`
}

/** Каркас письма: единый минимальный стиль без внешних ресурсов. */
function wrapHtml(storeName: string, title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="ru">
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#18181b;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:32px;">
      <tr><td style="padding-bottom:8px;font-size:14px;color:#71717a;">${escapeHtml(storeName)}</td></tr>
      <tr><td style="padding-bottom:16px;font-size:20px;font-weight:600;">${escapeHtml(title)}</td></tr>
      <tr><td style="padding-bottom:24px;font-size:15px;line-height:1.6;">${bodyHtml}</td></tr>
      <tr><td style="font-size:13px;color:#a1a1aa;">Это автоматическое письмо магазина «${escapeHtml(storeName)}». Не отвечайте на него.</td></tr>
    </table>
  </td></tr></table>
</body>
</html>`
}

/** Кнопка-ссылка + дублирующая ссылка текстом (если клик запрещен). */
function actionLink(url: string): string {
  const htmlUrl = escapeHtml(url)
  return `<p style="padding-bottom:16px;"><a href="${htmlUrl}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-size:15px;">Открыть ссылку</a></p>
<p style="padding-bottom:16px;font-size:13px;color:#71717a;word-break:break-all;">Или скопируйте ссылку в адресную строку:<br>${htmlUrl}</p>`
}

// ── Шаблон: восстановление пароля ───────────────────────────────────────────
// data: { token, email } — из события auth.password_reset (email = entity_id,
// событие эмитится только для существующих identity).

function renderPasswordReset(
  data: TemplateData,
  ctx: TemplateRenderContext,
  admin = false
): RenderedEmail {
  const email = str(data, "email")
  const token = str(data, "token")
  if (admin && !ctx.admin_url) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Admin public URL is not configured")
  const url = link(admin ? ctx.admin_url! : ctx.site_url, "/reset-password", [
    ["token", token],
    ...(!admin ? [["email", email] as [string, string]] : []),
  ])
  const subject = `Сброс пароля — ${ctx.store_name}`
  const text = [
    "Здравствуйте!",
    "",
    `Вы запросили сброс пароля в магазине «${ctx.store_name}» для аккаунта ${email}.`,
    "",
    "Откройте ссылку и задайте новый пароль:",
    url,
    "",
    "Ссылка одноразовая и действует 15 минут.",
    "Если вы не запрашивали сброс пароля, проигнорируйте это письмо — пароль останется прежним.",
  ].join("\n")
  const html = wrapHtml(
    ctx.store_name,
    "Сброс пароля",
    `<p>Вы запросили сброс пароля для аккаунта <strong>${escapeHtml(email)}</strong>.</p>
${actionLink(url)}
<p>Ссылка одноразовая и действует 15 минут. Если вы не запрашивали сброс пароля, просто проигнорируйте это письмо — пароль останется прежним.</p>`
  )
  return { subject, text, html }
}

// ── Шаблон: подтверждение переноса заказа ───────────────────────────────────
// data: { token, email, display_id, order_id } — из события
// order.transfer_requested (получатель — email заказа, не инициатор).

function renderOrderTransfer(
  data: TemplateData,
  ctx: TemplateRenderContext
): RenderedEmail {
  const email = str(data, "email")
  const token = str(data, "token")
  const displayId = str(data, "display_id")
  const orderId = str(data, "order_id")
  const url = link(ctx.site_url, "/account/order-transfer", [
    ["token", token],
    ["order_id", orderId],
  ])
  const subject = `Подтверждение переноса заказа №${displayId} — ${ctx.store_name}`
  const text = [
    "Здравствуйте!",
    "",
    `Поступил запрос на перенос заказа №${displayId} в магазине «${ctx.store_name}» на аккаунт покупателя ${email}.`,
    "",
    "Если это ваш заказ и вы хотите перенести его в свой аккаунт, подтвердите перенос по ссылке:",
    url,
    "",
    "Ссылка одноразовая. Если вы не инициировали перенос, проигнорируйте это письмо — заказ останется без изменений.",
  ].join("\n")
  const html = wrapHtml(
    ctx.store_name,
    `Перенос заказа №${escapeHtml(displayId)}`,
    `<p>Поступил запрос на перенос заказа <strong>№${escapeHtml(displayId)}</strong> на аккаунт покупателя <strong>${escapeHtml(email)}</strong>.</p>
${actionLink(url)}
<p>Если вы не инициировали перенос, проигнорируйте это письмо — заказ останется без изменений.</p>`
  )
  return { subject, text, html }
}

// ── Транзакционные шаблоны (этап 6.4, решение №43) ───────────────────────────
//
// Данные собираются подписчиками из серверных данных заказа (Query API):
// получатель — email заказа; суммы — серверные поля заказа/платежа;
// никаких токенов и идентификаторов доступа к заказу в письмах нет
// (cart_id не используется как публичный токен).

type ItemRow = { title: string; quantity: number }

/** Формат денежной суммы (основные единицы: 1670 → «1 670,00 ₽»). */
function money(amount: unknown, currency: string): string {
  const value = Number(amount ?? 0)
  try {
    return new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency: currency || "rub",
      currencyDisplay: "narrowSymbol",
    }).format(value)
  } catch {
    return `${value} ${currency}`.trim()
  }
}

function itemsList(items: ItemRow[]): { text: string; html: string } {
  const text = items
    .map((item) => `— ${item.title} × ${item.quantity}`)
    .join("\n")
  const html = items
    .map(
      (item) =>
        `<p style="margin:0 0 8px;">${escapeHtml(item.title)} × ${escapeHtml(item.quantity)}</p>`
    )
    .join("")
  return { text, html }
}

/** Итоги заказа в письме «заказ оформлен». */
function totalsRows(
  data: TemplateData,
  currency: string
): { text: string[]; html: string } {
  const rows: Array<[string, number | null]> = [
    ["Товары", numOrNull(data, "item_total")],
    ["Скидка", numOrNull(data, "discount_total")],
    ["Доставка", numOrNull(data, "shipping_total")],
    ["Налог", numOrNull(data, "tax_total")],
  ]
  const text: string[] = []
  const htmlParts: string[] = []
  for (const [label, value] of rows) {
    if (value !== null && value !== 0) {
      const line = `${label}: ${money(value, currency)}`
      text.push(line)
      htmlParts.push(
        `<div style="display:flex;justify-content:space-between;margin:0 0 4px;"><span>${escapeHtml(label)}</span><span>${escapeHtml(money(value, currency))}</span></div>`
      )
    }
  }
  const total = numOrNull(data, "total")
  if (total !== null) {
    text.push(`Итого: ${money(total, currency)}`)
    htmlParts.push(
      `<div style="display:flex;justify-content:space-between;margin:8px 0 0;padding-top:8px;border-top:1px solid #e4e4e7;font-weight:600;"><span>Итого</span><span>${escapeHtml(money(total, currency))}</span></div>`
    )
  }
  return { text, html: htmlParts.join("") }
}

function numOrNull(data: TemplateData, key: string): number | null {
  const value = data[key]
  return typeof value === "number" ? value : null
}

function optStr(data: TemplateData, key: string): string | null {
  const value = data[key]
  return typeof value === "string" && value !== "" ? value : null
}

// data: { display_id, currency_code, items[{title,quantity}],
//         item_total, shipping_total, discount_total, tax_total, total,
//         shipping_method?, payment_method?, payment_note? }
function renderOrderPlaced(
  data: TemplateData,
  ctx: TemplateRenderContext
): RenderedEmail {
  const displayId = str(data, "display_id")
  const currency = str(data, "currency_code")
  const items = (data.items as ItemRow[] | undefined) ?? []
  const list = itemsList(items)
  const totals = totalsRows(data, currency)
  const shippingMethod = optStr(data, "shipping_method")
  const paymentMethod = optStr(data, "payment_method")
  const paymentNote = optStr(data, "payment_note")

  const detailsText: string[] = []
  const detailsHtml: string[] = []
  if (shippingMethod) {
    detailsText.push(`Способ доставки: ${shippingMethod}`)
    detailsHtml.push(`<p style="margin:0 0 4px;">Способ доставки: <strong>${escapeHtml(shippingMethod)}</strong></p>`)
  }
  if (paymentMethod) {
    detailsText.push(`Способ оплаты: ${paymentMethod}`)
    detailsHtml.push(`<p style="margin:0 0 4px;">Способ оплаты: <strong>${escapeHtml(paymentMethod)}</strong></p>`)
  }
  if (paymentNote) {
    detailsText.push(`Статус оплаты: ${paymentNote}`)
    detailsHtml.push(`<p style="margin:0 0 4px;">Статус оплаты: ${escapeHtml(paymentNote)}</p>`)
  }

  const subject = `Заказ №${displayId} оформлен — ${ctx.store_name}`
  const text = [
    "Здравствуйте!",
    "",
    `Спасибо за заказ! Заказ №${displayId} в магазине «${ctx.store_name}» принят.`,
    "",
    "Состав заказа:",
    list.text,
    "",
    ...totals.text,
    ...(detailsText.length ? ["", ...detailsText] : []),
    "",
    "Мы сообщим о статусе оплаты и отправке отдельных писем.",
  ].join("\n")
  const html = wrapHtml(
    ctx.store_name,
    `Заказ №${escapeHtml(displayId)} оформлен`,
    `<p>Спасибо за заказ! Заказ <strong>№${escapeHtml(displayId)}</strong> принят.</p>
<p style="margin:0 0 8px;font-weight:600;">Состав заказа:</p>
${list.html}
<div style="padding:16px 0;">${totals.html}</div>
${detailsHtml.join("")}
<p>Мы сообщим о статусе оплаты и отправке отдельными письмами.</p>`
  )
  return { subject, text, html }
}

// data: { display_id, currency_code, amount, paid_total, total, cod }
function renderPaymentCaptured(
  data: TemplateData,
  ctx: TemplateRenderContext
): RenderedEmail {
  const displayId = str(data, "display_id")
  const currency = str(data, "currency_code")
  const amount = num(data, "amount")
  const paidTotal = num(data, "paid_total")
  const total = num(data, "total")
  const isFull = paidTotal >= total
  const subject = `Оплата заказа №${displayId} получена — ${ctx.store_name}`

  const statusText = isFull
    ? `Заказ оплачен полностью: ${money(paidTotal, currency)} из ${money(total, currency)}.`
    : `Получена частичная оплата: ${money(paidTotal, currency)} из ${money(total, currency)} (остаток — ${money(total - paidTotal, currency)}).`
  const text = [
    "Здравствуйте!",
    "",
    `Мы получили оплату ${money(amount, currency)} по заказу №${displayId} магазина «${ctx.store_name}».`,
    "",
    statusText,
  ].join("\n")
  const html = wrapHtml(
    ctx.store_name,
    `Оплата заказа №${escapeHtml(displayId)} получена`,
    `<p>Мы получили оплату <strong>${escapeHtml(money(amount, currency))}</strong> по заказу <strong>№${escapeHtml(displayId)}</strong>.</p>
<p>${escapeHtml(statusText)}</p>`
  )
  return { subject, text, html }
}

// data: { display_id, currency_code, total, had_payments }
function renderOrderCanceled(
  data: TemplateData,
  ctx: TemplateRenderContext
): RenderedEmail {
  const displayId = str(data, "display_id")
  const currency = str(data, "currency_code")
  const total = num(data, "total")
  const hadPayments = data.had_payments === true
  const subject = `Заказ №${displayId} отменен — ${ctx.store_name}`
  const refundNote = hadPayments
    ? "Если по заказу была получена оплата, возврат средств инициирован автоматически — о возврате придет отдельное письмо."
    : "Оплата по заказу не была получена."
  const text = [
    "Здравствуйте!",
    "",
    `Заказ №${displayId} в магазине «${ctx.store_name}» отменен (сумма заказа — ${money(total, currency)}).`,
    "",
    refundNote,
    "",
    "Если вы не запрашивали отмену, свяжитесь с поддержкой магазина.",
  ].join("\n")
  const html = wrapHtml(
    ctx.store_name,
    `Заказ №${escapeHtml(displayId)} отменен`,
    `<p>Заказ <strong>№${escapeHtml(displayId)}</strong> отменен (сумма заказа — ${escapeHtml(money(total, currency))}).</p>
<p>${escapeHtml(refundNote)}</p>`
  )
  return { subject, text, html }
}

// data: { display_id, currency_code, amount, refunded_total, paid_total, cod }
function renderPaymentRefunded(
  data: TemplateData,
  ctx: TemplateRenderContext
): RenderedEmail {
  const displayId = str(data, "display_id")
  const currency = str(data, "currency_code")
  const amount = num(data, "amount")
  const refundedTotal = num(data, "refunded_total")
  const paidTotal = num(data, "paid_total")
  const isFull = refundedTotal >= paidTotal
  const cod = data.cod === true
  const subject = `Возврат по заказу №${displayId} — ${ctx.store_name}`

  const scopeText = isFull
    ? `Возврат оформлен на всю полученную оплату: ${money(refundedTotal, currency)} из ${money(paidTotal, currency)}.`
    : `Оформлен частичный возврат: возвращено ${money(refundedTotal, currency)} из оплаченных ${money(paidTotal, currency)}.`
  const howText = cod
    ? "Заказ был оплачен при получении: возврат средств оформляется вручную — с вами свяжутся о способе и сроке возврата."
    : "Средства возвращаются на способ оплаты; срок зачисления зависит от банка (обычно до 10 рабочих дней)."
  const text = [
    "Здравствуйте!",
    "",
    `По заказу №${displayId} магазина «${ctx.store_name}» оформлен возврат ${money(amount, currency)}.`,
    "",
    scopeText,
    howText,
  ].join("\n")
  const html = wrapHtml(
    ctx.store_name,
    `Возврат по заказу №${escapeHtml(displayId)}`,
    `<p>По заказу <strong>№${escapeHtml(displayId)}</strong> оформлен возврат <strong>${escapeHtml(money(amount, currency))}</strong>.</p>
<p>${escapeHtml(scopeText)}</p>
<p>${escapeHtml(howText)}</p>`
  )
  return { subject, text, html }
}

// data: { display_id, items[{title,quantity}], tracking_number?,
//         tracking_url?, partial }
function renderOrderShipped(
  data: TemplateData,
  ctx: TemplateRenderContext
): RenderedEmail {
  const displayId = str(data, "display_id")
  const items = (data.items as ItemRow[] | undefined) ?? []
  const list = itemsList(items)
  const trackingNumber = optStr(data, "tracking_number")
  const trackingUrl = optStr(data, "tracking_url")
  const partial = data.partial === true
  const subject = `Заказ №${displayId} отправлен — ${ctx.store_name}`

  const heading = partial
    ? `Часть заказа №${displayId} отправлена:`
    : `Заказ №${displayId} отправлен:`
  const partialNote = partial
    ? "Это частичная отправка: остальные позиции заказа будут отправлены отдельными отправлениями."
    : ""
  const trackingText: string[] = []
  const trackingHtml: string[] = []
  if (trackingNumber) {
    trackingText.push(`Трек-номер: ${trackingNumber}`)
    trackingHtml.push(
      `<p style="margin:0 0 4px;">Трек-номер: <strong>${escapeHtml(trackingNumber)}</strong></p>`
    )
    if (trackingUrl) {
      trackingText.push(`Отслеживание: ${trackingUrl}`)
      trackingHtml.push(
        `<p style="margin:0 0 4px;"><a href="${escapeHtml(trackingUrl)}">${escapeHtml(trackingUrl)}</a></p>`
      )
    }
  }

  const text = [
    "Здравствуйте!",
    "",
    heading,
    list.text,
    "",
    ...trackingText,
    ...(trackingText.length ? [""] : []),
    ...(partialNote ? [partialNote, ""] : []),
    `Спасибо за покупку в магазине «${ctx.store_name}»!`,
  ].join("\n")
  const html = wrapHtml(
    ctx.store_name,
    partial
      ? `Часть заказа №${escapeHtml(displayId)} отправлена`
      : `Заказ №${escapeHtml(displayId)} отправлен`,
    `<p>${escapeHtml(heading)}</p>
${list.html}
${trackingHtml.join("")}
${partialNote ? `<p>${escapeHtml(partialNote)}</p>` : ""}
<p>Спасибо за покупку!</p>`
  )
  return { subject, text, html }
}

// data: { display_id, items[{title,quantity}], partial }
function renderOrderDelivered(
  data: TemplateData,
  ctx: TemplateRenderContext
): RenderedEmail {
  const displayId = str(data, "display_id")
  const items = (data.items as ItemRow[] | undefined) ?? []
  const list = itemsList(items)
  const partial = data.partial === true
  const subject = `Заказ №${displayId} доставлен — ${ctx.store_name}`

  const heading = partial
    ? `Часть заказа №${displayId} доставлена:`
    : `Заказ №${displayId} доставлен:`
  const partialNote = partial
    ? "Доставлена часть заказа; остальные позиции в пути."
    : ""
  const text = [
    "Здравствуйте!",
    "",
    heading,
    list.text,
    ...(partialNote ? ["", partialNote] : []),
    "",
    `Спасибо за покупку в магазине «${ctx.store_name}»!`,
  ].join("\n")
  const html = wrapHtml(
    ctx.store_name,
    partial
      ? `Часть заказа №${escapeHtml(displayId)} доставлена`
      : `Заказ №${escapeHtml(displayId)} доставлен`,
    `<p>${escapeHtml(heading)}</p>
${list.html}
${partialNote ? `<p>${escapeHtml(partialNote)}</p>` : ""}
<p>Спасибо за покупку!</p>`
  )
  return { subject, text, html }
}

/** Обязательное число из data (строгий контракт подписчика). */
function num(data: TemplateData, key: string): number {
  const value = data[key]
  if (typeof value !== "number") {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Шаблону не хватает данных: "${key}"`
    )
  }
  return value
}

function renderFormManager(data: TemplateData): RenderedEmail {
  const text = `Новый ответ формы «${str(data, "title")}». Номер: ${str(data, "submission_id")}. Откройте раздел «Формы» в Medusa Admin.`
  return { subject: "Новый ответ формы", text, html: `<p>${escapeHtml(text)}</p>` }
}
function renderFormConfirmation(data: TemplateData): RenderedEmail {
  const text = str(data, "message")
  return { subject: "Ответ формы сохранен", text, html: `<p>${escapeHtml(text)}</p>` }
}

const TEMPLATES: Record<
  string,
  (data: TemplateData, ctx: TemplateRenderContext) => RenderedEmail
> = {
  "form-submission-manager": renderFormManager,
  "form-submission-confirmation": renderFormConfirmation,
  "customer-password-reset": renderPasswordReset,
  "admin-password-reset": (data, ctx) => renderPasswordReset(data, ctx, true),
  "order-transfer-request": renderOrderTransfer,
  "order-placed": renderOrderPlaced,
  "payment-captured": renderPaymentCaptured,
  "order-canceled": renderOrderCanceled,
  "payment-refunded": renderPaymentRefunded,
  "order-shipped": renderOrderShipped,
  "order-delivered": renderOrderDelivered,
}

/** Имена шаблонов (для диагностики неизвестного template). */
export const TEMPLATE_NAMES = Object.keys(TEMPLATES)

export function renderTemplate(
  notification: NotificationTypes.ProviderSendNotificationDTO,
  ctx: TemplateRenderContext
): RenderedEmail | null {
  const render = TEMPLATES[notification.template]
  if (!render) {
    return null
  }
  return render((notification.data as TemplateData) ?? {}, ctx)
}
