import type { CartItem } from '#shared/types/private-commerce'
import type { CommerceErrorData } from '#shared/types/commerce'
export function cartItemCount(items: CartItem[] | null | undefined): number { return (items ?? []).reduce((count, item) => count + item.quantity, 0) }
export function cartQuantity(value: string): number | null { const n = Number(value); return value.trim() && Number.isSafeInteger(n) && n > 0 ? n : null }
export function cartErrorMessage(error?: CommerceErrorData | null): string {
  if (error?.statusCode === 404 || /(?:variant|вариант).*(?:not.*exist|not.*found|unavailable|не.*найден|недоступ)/i.test(error?.message ?? '')) return 'Товар или вариант больше недоступен. Обновите корзину или удалите позицию.'
  if (/stock|inventory|quantity|остат|количеств/i.test(error?.message ?? '')) return 'Нужное количество товара недоступно. Уменьшите количество и попробуйте снова.'
  if (error?.statusCode === 409) return 'Корзина изменилась. Обновите её и повторите действие.'
  return 'Не удалось изменить корзину. Обновите данные и попробуйте снова.'
}
