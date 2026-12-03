import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework/subscribers"
import { syncEntityUrls } from "../utils/url-redirects"
import type { UrlEntityType } from "../modules/url-redirects/utils/paths"
const resources: Record<string, UrlEntityType> = { "product.product": "product", "product.product-category": "category", "product.product-collection": "collection", "content.content-page": "page", "content.content-news": "news" }
export default async function urlRedirectsSubscriber({ event, container }: SubscriberArgs<{ id: string }>): Promise<void> {
  const type = resources[event.name.slice(0, event.name.lastIndexOf("."))]
  if (type) await syncEntityUrls(container, type, [{ id: event.data.id }])
}
export const config: SubscriberConfig = { event: Object.keys(resources).flatMap(name => ["created", "updated", "deleted"].map(action => `${name}.${action}`)) }
