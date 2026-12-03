import { Button } from '@medusajs/ui'
// Native Medusa admin.storefrontUrl, injected by its bundler from NUXT_PUBLIC_SITE_URL.
declare const __STOREFRONT_URL__: string | undefined
import { storefrontContentUrl } from "../../lib/content-form-utils"
export function OpenOnSite({ type, slug, published }: { type: 'page' | 'news'; slug: string; published: boolean }) {
  const url = storefrontContentUrl(typeof __STOREFRONT_URL__ === 'undefined' ? undefined : __STOREFRONT_URL__, type, slug)
  if (!published) return null
  return url ? <Button variant="secondary" size="small" asChild><a href={url} target="_blank" rel="noopener noreferrer">Открыть на сайте</a></Button> : <Button variant="secondary" size="small" disabled title="Настройте NUXT_PUBLIC_SITE_URL для Medusa Admin">Открыть на сайте</Button>
}
