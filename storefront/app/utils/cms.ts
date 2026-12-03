import type { NewsArticle } from '#shared/types/content'
export interface ContentCrumb { label: string; to?: string }
// Single-segment CMS routes must not occupy the shop's reserved namespace.
const reserved = new Set(['account','api','auth','cart','catalog','categories','checkout','collection','collections','content','favorites','login','logout','news','order','orders','pages','product','products','profile','register','search','admin','app','store','health','hooks','reset-password'])
export const isContentSlug = (slug: unknown): slug is string => typeof slug === 'string' && slug.length <= 128 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
export const isPageSlug = (slug: unknown): slug is string => isContentSlug(slug) && !reserved.has(slug)
export function contentExcerpt(article: Pick<NewsArticle, 'excerpt' | 'body'>): string {
  return article.excerpt ?? article.body.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[#*`_>~]/g, '').replace(/\s+/g, ' ').trim().slice(0, 180)
}
export function contentDate(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(value))
}
export function jsonLd(value: unknown): string { return JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029') }
export function breadcrumbData(crumbs: ContentCrumb[], path: string, siteUrl: string) {
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map((crumb, index) => ({ '@type': 'ListItem', position: index + 1, name: crumb.label, item: new URL(crumb.to ?? path, siteUrl).href })) }
}
