import { afterAll, beforeAll, describe, expect, it } from 'vitest'
const base = process.env.TEST_STOREFRONT_URL!, medusa = process.env.NUXT_MEDUSA_URL!, stamp = `cms-${Date.now()}`
let token = '', pageId = '', newsId = '', categoryId = '', formId = ''
let originalSeo: Record<string, unknown> = {}
async function admin<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(`${medusa}${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  expect(r.ok, `${method} ${path}: ${r.status}`).toBe(true)
  return await r.json() as T
}
async function html(path: string) { const response = await fetch(`${base}${path}`, { redirect: 'manual' }); return { status: response.status, text: await response.text(), location: response.headers.get('location') } }
beforeAll(async () => {
  token = (await admin<{ token: string }>('/auth/user/emailpass', 'POST', { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })).token
  originalSeo = (await admin<{ site_settings: { seo: Record<string, unknown> } }>('/admin/content/site-settings')).site_settings?.seo ?? {}
  categoryId = (await admin<{ news_category: { id: string } }>('/admin/content/news-categories', 'POST', { title: stamp, slug: stamp })).news_category.id
  formId = (await admin<{ form: { id: string } }>('/admin/forms', 'POST', { title: 'CMS form fixture', slug: stamp, active: true, fields: [{ key: 'message', type: 'text', label: 'Ваш вопрос', required: true }], consent: { required: true, text: 'Согласие fixture', version: '1' } })).form.id
  pageId = (await admin<{ content_page: { id: string } }>('/admin/content/pages', 'POST', { title: 'CMS Page Fixture', slug: stamp, body: '## SSR body\n\n**Published without rebuild**', form_slugs: [stamp] })).content_page.id
  newsId = (await admin<{ content_news: { id: string } }>('/admin/content/news', 'POST', { title: 'CMS News Fixture', slug: stamp, body: '## Article body\n\nText', excerpt: 'News excerpt fixture', category_id: categoryId })).content_news.id
})
afterAll(async () => {
  if (!token) return
  await admin('/admin/content/site-settings', 'POST', { seo: originalSeo })
  if (pageId) await admin(`/admin/content/pages/${pageId}`, 'DELETE')
  if (newsId) await admin(`/admin/content/news/${newsId}`, 'DELETE')
  if (formId) {
    const rows = await admin<{ submissions: Array<{ id: string }> }>(`/admin/forms/${formId}/submissions`)
    for (const row of rows.submissions) await admin(`/admin/form-submissions/${row.id}`, 'DELETE')
    await admin(`/admin/forms/${formId}`, 'DELETE')
  }
  if (categoryId) await admin(`/admin/content/news-categories/${categoryId}`, 'DELETE')
})
describe('CMS pages in real Nuxt SSR with Medusa ContentSource', () => {
  it('drafts and missing materials are real 404s; shop routes stay reserved', async () => {
    expect((await html(`/${stamp}`)).status).toBe(404)
    expect((await html(`/news/${stamp}`)).status).toBe(404)
    expect((await html(`/${stamp}-missing`)).status).toBe(404)
    const account = await html('/account')
    expect(account.status).toBe(302)
    expect(account.location).toContain('/login')
    expect((await html('/catalog')).status).toBe(200)
  })
  it('publishes arbitrary pages/news without a build and returns body + forms in SSR HTML', async () => {
    await admin(`/admin/content/pages/${pageId}/publish`, 'POST', {})
    await admin(`/admin/content/news/${newsId}/publish`, 'POST', {})
    const page = await html(`/${stamp}`); expect(page.status).toBe(200)
    expect(page.text).toContain('<strong>Published without rebuild</strong>')
    expect(page.text).toContain('Ваш вопрос'); expect(page.text).toContain('Согласие fixture')
    const article = await html(`/news/${stamp}`); expect(article.status).toBe(200)
    expect(article.text).toContain('News excerpt fixture'); expect(article.text).toContain('Article body')
    expect(article.text).toContain('"@type":"Article"'); expect(article.text).toContain('"@type":"BreadcrumbList"')
  })
  it('reflects edits and the global SEO template in initial HTML without rebuilding', async () => {
    await admin('/admin/content/site-settings', 'POST', { seo: { metaTitleTemplate: '%s | CMS fixture', metaDescription: 'Global CMS fixture description' } })
    await admin(`/admin/content/pages/${pageId}`, 'POST', { body: '## Updated body fixture' })
    await expect.poll(async () => (await html(`/${stamp}`)).text, { timeout: 3000, interval: 100 }).toContain('<title>CMS Page Fixture | CMS fixture</title>')
    const response = await html(`/${stamp}`)
    expect(response.text).toContain('Updated body fixture'); expect(response.text).toContain('Global CMS fixture description')
  })
  it('honors individual title/H1/description/canonical/robots without applying the global title twice', async () => {
    await admin(`/admin/content/pages/${pageId}`, 'POST', { seo: { metaTitle: 'Explicit CMS title', metaDescription: 'Explicit CMS description', h1: 'Explicit CMS heading', canonicalUrl: 'https://shop.example/canonical-page', robotsIndex: false, robotsFollow: false } })
    const response = await html(`/${stamp}`)
    expect(response.text).toContain('<title>Explicit CMS title</title>')
    expect(response.text).not.toContain('<title>Explicit CMS title |')
    expect(response.text).toContain('Explicit CMS heading'); expect(response.text).toContain('Explicit CMS description')
    expect(response.text).toContain('https://shop.example/canonical-page'); expect(response.text).toContain('noindex,nofollow')
  })
  it('filters news by rubric and exposes SSR pagination without soft 404s', async () => {
    const response = await html(`/news?category=${stamp}&limit=1`)
    expect(response.status).toBe(200); expect(response.text).toContain('CMS News Fixture'); expect(response.text).toContain('noindex,follow')
    expect((await html(`/news?category=${stamp}&page=999`)).status).toBe(404)
  })
  it('submits the registered form through the existing protected BFF', async () => {
    const response = await fetch(`${base}/api/commerce/forms/${stamp}/submissions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: process.env.NUXT_PUBLIC_SITE_URL! }, body: JSON.stringify({ values: { message: 'CMS answer fixture' }, consent: true, idempotency_key: `${stamp}-answer` }) })
    expect(response.status).toBe(200)
    const rows = await admin<{ count: number }>(`/admin/forms/${formId}/submissions`); expect(rows.count).toBe(1)
  })
  it('returns real HTTP 301 for renamed CMS URLs, including HEAD, with one hop to the current slug', async () => {
    for (const [kind, id, prefix] of [['pages', pageId, ''], ['news', newsId, '/news']] as const) {
      await admin(`/admin/content/${kind}/${id}`, 'POST', { slug: `${stamp}-new` })
      const response = await html(`${prefix}/${stamp}`)
      expect(response.status).toBe(301); expect(response.location).toBe(`${prefix}/${stamp}-new`)
      const head = await fetch(`${base}${prefix}/${stamp}`, { method: 'HEAD', redirect: 'manual' })
      expect(head.status).toBe(301); expect(head.headers.get('location')).toBe(`${prefix}/${stamp}-new`)
      expect((await html(`${prefix}/${stamp}-new`)).status).toBe(200)
    }
  })
  it('unpublishing removes material immediately and returns an actual 404', async () => {
    await admin(`/admin/content/pages/${pageId}/unpublish`, 'POST', {})
    await admin(`/admin/content/news/${newsId}/unpublish`, 'POST', {})
    expect((await html(`/${stamp}`)).status).toBe(404)
    expect((await html(`/news/${stamp}`)).status).toBe(404)
    expect((await html(`/${stamp}-new`)).status).toBe(404)
    expect((await html(`/news/${stamp}-new`)).status).toBe(404)
  })
})
