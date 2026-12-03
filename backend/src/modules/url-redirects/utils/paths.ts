import { MedusaError } from "@medusajs/framework/utils"
export const entityTypes = ["product", "category", "collection", "page", "news"] as const
export type UrlEntityType = typeof entityTypes[number]
const bad = () => new MedusaError(MedusaError.Types.INVALID_DATA, "Некорректный внутренний URL")
function segment(value: string): string {
  if (!value || value === "." || value === ".." || /[\\/%:?#\u0000-\u0020\u007f-\u009f]/.test(value)) throw bad()
  try { return encodeURIComponent(value) } catch { throw bad() }
}
export function normalizePath(value: string): string {
  if (typeof value !== "string" || value.length > 1000 || !value.startsWith("/") || value.startsWith("//") || /[\\#\u0000-\u0020\u007f]/.test(value)) throw bad()
  const [rawPath, query, extra] = value.split("?")
  if (extra !== undefined || rawPath.includes("//")) throw bad()
  let path: string
  try { path = rawPath.split("/").slice(1).filter((part, i, all) => part || i !== all.length - 1).map(part => segment(decodeURIComponent(part))).join("/") } catch { throw bad() }
  path = `/${path}`
  if (query !== undefined) {
    const entries = [...new URLSearchParams(query)]
    if (path !== "/catalog" || entries.length !== 1 || !["category", "collection"].includes(entries[0][0])) throw bad()
    return `${path}?${entries[0][0]}=${segment(entries[0][1])}`
  }
  return path
}
export function entityPath(type: UrlEntityType, handle: string): string {
  const slug = segment(handle)
  return type === "product" ? `/product/${slug}` : type === "category" ? `/catalog?category=${slug}` : type === "collection" ? `/catalog?collection=${slug}` : type === "news" ? `/news/${slug}` : `/${slug}`
}
export function assertAliasPath(path: string): void {
  const first = path.split(/[/?]/)[1].toLowerCase()
  if (path === "/" || ["api", "admin", "app", "store", "auth", "hooks", "health", "_nuxt", "_ipx", "cart", "checkout", "account", "login", "register", "reset-password", "robots.txt", "sitemap.xml", "favicon.ico"].includes(first) || ["/catalog", "/product", "/news"].includes(path)) throw bad()
}
