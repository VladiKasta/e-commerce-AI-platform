import type { MedusaStoreRequest } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
/** Same publication/channel rules as Store products; shared by SEO and Reviews. */
export async function visibleProduct(req: MedusaStoreRequest, selector: { id?: string; handle?: string }, fields: string[], notFound = "Product was not found"): Promise<Record<string, unknown>> {
  if (!selector.id && !selector.handle) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Missing product route identifier")
  const channels = req.publishable_key_context.sales_channel_ids
  if (!channels.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Publishable key needs to have a sales channel configured")
  const query = req.scope.resolve<{ graph(input: { entity: string; fields: string[]; filters: Record<string, unknown> }): Promise<{ data: Array<Record<string, unknown>> }> }>(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "product", fields, filters: { ...selector, status: "published", sales_channels: { id: channels } } })
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, notFound)
  return data[0]
}
