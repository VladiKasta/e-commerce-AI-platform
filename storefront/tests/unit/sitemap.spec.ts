import { expect, it } from 'vitest'
import { collectPages, sitemapDocument } from '../../server/utils/sitemap'

it('continues past the search window and accepts shorter upstream pages', async () => {
  const handles = new Set<number>()
  await collectPages(async offset => ({
    total: 5013, items: Array.from({ length: Math.min(87, 5013 - offset) }, (_, i) => offset + i),
  }), id => handles.add(id))
  expect(handles.size).toBe(5013)
  expect(handles.has(5012)).toBe(true)
})
it('refuses truncated listings', async () => {
  await expect(collectPages(async () => ({ items: [], total: 1 }), () => {})).rejects.toThrow()
})
it('omits duplicates, noncanonical and noindex URLs, escapes XML and rejects another origin', () => {
  const map = sitemapDocument('https://shop.example')
  map.add('/catalog?a=1&b=2')
  map.add('/catalog?a=1&b=2')
  map.add('/hidden', { robotsIndex: false })
  map.add('/alias', { canonicalUrl: '/main' })
  expect(map.xml().match(/<loc>.*?<\/loc>/g)).toEqual(['<loc>https://shop.example/catalog?a=1&amp;b=2</loc>'])
  expect(() => map.add('//other.example')).toThrow()
})
