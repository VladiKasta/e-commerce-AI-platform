// Test layer only. Creates a fake identity for the real BFF against in-memory upstream.
import { commerceSession } from '../../../../../server/utils/commerce/session'
export default defineEventHandler(async event => {
  const config = useRuntimeConfig()
  if (config.medusaUrl !== 'http://127.0.0.1:19096' || getRequestHost(event) !== '127.0.0.1:19306') throw createError({ statusCode: 404 })
  const session = await commerceSession(event)
  await session.update({ token: 'fixture-customer-token', cartId: undefined })
  return sendRedirect(event, '/product/fixture-multi')
})
