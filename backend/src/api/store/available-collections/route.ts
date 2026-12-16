import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

interface Query {
  graph(input: {
    entity: string
    fields: string[]
    filters: Record<string, unknown>
    pagination?: { skip: number; take: number; order: Record<string, "ASC"> }
  }): Promise<{ data: Array<Record<string, unknown>>; metadata?: { count: number } }>
}

/** Collections with published products in the key's sales channels. */
export async function GET(req: MedusaStoreRequest, res: MedusaResponse) {
  const number = (value: unknown, fallback: number, max: number) => {
    if (value === undefined) return fallback
    if (typeof value !== "string" || !/^\d+$/.test(value) || Number(value) > max) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid pagination")
    }
    return Number(value)
  }
  const limit = number(req.query.limit, 50, 100)
  const offset = number(req.query.offset, 0, Number.MAX_SAFE_INTEGER)
  if (!limit) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid limit")
  const channels = req.publishable_key_context?.sales_channel_ids ?? []
  if (!channels.length) {
    res.json({ collections: [], count: 0, limit, offset })
    return
  }
  const query = req.scope.resolve<Query>(ContainerRegistrationKeys.QUERY)
  const { data: products } = await query.graph({
    entity: "product",
    fields: ["collection_id", "sales_channels.id"],
    filters: { status: "published", collection_id: { $ne: null } },
  })
  const ids = [...new Set(products.filter(product =>
    Array.isArray(product.sales_channels) && product.sales_channels.some(
      (channel: { id: string }) => channels.includes(channel.id)
    )
  ).map(product => product.collection_id).filter((id): id is string => typeof id === "string"))]
  if (!ids.length) {
    res.json({ collections: [], count: 0, limit, offset })
    return
  }
  const result = await query.graph({
    entity: "product_collection",
    fields: ["id", "title", "handle", "created_at", "updated_at"],
    filters: { id: ids },
    pagination: { skip: offset, take: limit, order: { title: "ASC", id: "ASC" } },
  })
  res.json({ collections: result.data, count: result.metadata?.count ?? 0, limit, offset })
}
