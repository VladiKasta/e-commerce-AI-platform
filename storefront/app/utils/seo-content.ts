import type { CommerceSeo, ContentMedia, SiteSettings } from "#shared/types/content"
export interface SeoContentInput {
  title?: string
  description?: string | null
  seo?: CommerceSeo | null
  global?: SiteSettings["seo"]
  ogImageFallbacks?: Array<string | null | undefined>
  path?: string
}
function publicUrl(value: string | undefined, siteUrl: string): string | undefined {
  if (!value || value.startsWith("//")) return undefined
  try {
    const url = new URL(value, siteUrl)
    return (value.startsWith("/") || /^https?:\/\//i.test(value)) && ["http:", "https:"].includes(url.protocol) ? url.href : undefined
  } catch { return undefined }
}
/** Presentation fallback only; commerce data and publication rules remain server-owned. */
export function resolveSeoContent(input: SeoContentInput, siteUrl: string) {
  const seo = input.seo
  const title = seo?.metaTitle ?? (input.global?.metaTitleTemplate?.includes("%s")
    ? input.global.metaTitleTemplate.replaceAll("%s", input.title ?? "") : input.title ?? "")
  const candidate: ContentMedia | undefined = seo?.ogImage ?? (input.ogImageFallbacks?.find(value => publicUrl(value ?? undefined, siteUrl))
    ? { url: input.ogImageFallbacks.find(value => publicUrl(value ?? undefined, siteUrl))!, alt: input.title ?? "" } : input.global?.ogImage)
  const imageUrl = candidate ? publicUrl(candidate.url, siteUrl) : undefined
  return { title, h1: seo?.h1 ?? input.title ?? "", description: seo?.metaDescription ?? input.description ?? input.global?.metaDescription,
    canonicalUrl: publicUrl(seo?.canonicalUrl, siteUrl) ?? publicUrl(input.path ?? "/", siteUrl),
    robots: `${seo?.robotsIndex === false ? "noindex" : "index"},${seo?.robotsFollow === false ? "nofollow" : "follow"}`,
    ogImage: candidate && imageUrl ? { ...candidate, url: imageUrl } : undefined,
    seoTextPosition: seo?.seoTextPosition ?? "after",
  }
}
