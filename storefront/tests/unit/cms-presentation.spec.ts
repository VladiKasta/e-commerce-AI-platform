import { beforeAll, describe, expect, it } from 'vitest'
import { breadcrumbData, contentDate, contentExcerpt, isContentSlug, isPageSlug, jsonLd } from '~/utils/cms'
import { resolveSeoContent } from '~/utils/seo-content'
let preview: typeof import('../../../backend/src/admin/lib/content-form-utils').storefrontContentUrl
beforeAll(async () => { preview = (await import(`${process.env.BACKEND_SRC_DIR ?? '/server/repo/backend/src'}/admin/lib/content-form-utils`)).storefrontContentUrl })
describe('CMS presentation and SSR SEO', () => {
  it('reserves store/system routes while accepting arbitrary informational slugs', () => {
    for (const slug of ['news', 'catalog', 'api', 'account', 'product', 'checkout', 'admin']) expect(isPageSlug(slug)).toBe(false)
    for (const slug of ['about', 'our-company', 'returns-2026']) expect(isPageSlug(slug)).toBe(true)
    for (const slug of ['../api', 'a/b', '<script>', '//host', '', ['about']]) expect(isContentSlug(slug)).toBe(false)
  })
  it('uses explicit excerpts, otherwise a short plain-text preview, and UTC dates', () => {
    expect(contentExcerpt({ excerpt: 'Explicit', body: 'ignored' })).toBe('Explicit')
    expect(contentExcerpt({ body: '# Title\n**Text** [link](/about) ![alt](/image.png)' })).toBe('Title Text link')
    expect(contentExcerpt({ body: 'x'.repeat(1000) })).toHaveLength(180)
    expect(contentDate('2026-12-03T23:59:00Z')).toContain('3 декабря 2026')
  })
  it('encodes closing script tags and produces absolute BreadcrumbList URLs', () => {
    expect(jsonLd({ text: '</script><img src=x onerror=alert(1)>\u2028' })).not.toContain('<')
    expect(JSON.parse(jsonLd({ text: '<script>' })).text).toBe('<script>')
    const data = breadcrumbData([{ label: 'Главная', to: '/' }, { label: 'Контакты' }], '/contacts', 'https://shop.example')
    expect(data.itemListElement.map(item => item.item)).toEqual(['https://shop.example/', 'https://shop.example/contacts'])
  })
  it('applies the global template once, respecting explicit individual overrides and robots', () => {
    const global = { metaTitleTemplate: '%s | Shop', metaDescription: 'Global' }
    expect(resolveSeoContent({ title: 'News', global }, 'https://shop.example').title).toBe('News | Shop')
    const seo = resolveSeoContent({ title: 'News', global, seo: { metaTitle: 'Explicit', h1: 'Heading', robotsIndex: false, robotsFollow: false }, path: '/news/item' }, 'https://shop.example')
    expect(seo).toMatchObject({ title: 'Explicit', h1: 'Heading', description: 'Global', robots: 'noindex,nofollow', canonicalUrl: 'https://shop.example/news/item' })
  })
  it('builds published Admin links from the configured public URL without a localhost fallback', () => {
    expect(preview('https://shop.example', 'page', 'about')).toBe('https://shop.example/about')
    expect(preview('https://shop.example', 'news', 'new-item')).toBe('https://shop.example/news/new-item')
    for (const base of [undefined, 'javascript:alert(1)', 'https://user:pass@shop.example']) expect(preview(base, 'page', 'about')).toBeNull()
  })
})

describe('server redirect boundary', () => {
  it('resolves only content/catalog aliases without intercepting API, assets or local CMS', async () => {
    const { redirectRequestPath, safeRedirectLocation } = await import('../../server/utils/redirect-path')
    const path = (value: string, source = 'medusa') => redirectRequestPath(new URL(value, 'https://shop.example'), source)
    expect(path('/old-page')).toBe('/old-page')
    expect(path('/legacy.html')).toBe('/legacy.html')
    expect(path('/news/old?utm_source=test')).toBe('/news/old')
    expect(path('/catalog?category=old')).toBe('/catalog?category=old')
    for (const value of ['/api/content/page/about','/_nuxt/app.js','/account','/news','/catalog?category=old&page=2','/favicon.ico']) expect(path(value)).toBeNull()
    expect(path('/about', 'local')).toBeNull()
    for (const value of ['//evil.example','https://evil.example','/\\evil','/old-page','/new\nLocation: x']) expect(safeRedirectLocation(value, '/old-page')).toBe(false)
    expect(safeRedirectLocation('/new-page', '/old-page')).toBe(true)
  })
})
