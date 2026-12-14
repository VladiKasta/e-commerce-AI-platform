import { describe, expect, it } from 'vitest'
import { renderHomeContent } from '../../server/utils/markdown/render-home'
import type { HomeContent } from '#shared/types/content'

describe('homepage presentation projection', () => {
  it('preserves missing/empty content without inventing blocks', () => {
    expect(renderHomeContent(null)).toBeNull()
    expect(renderHomeContent({ blocks: [] })).toEqual({ blocks: [] })
  })
  it('materializes safe HTML only beside text and preserves the source and order', () => {
    const home: HomeContent = { hero: { title: 'CMS title' }, blocks: [
      { type: 'text', heading: 'Heading', text: '**Text** [Link](/about)<script>attack()</script>' },
      { type: 'image', image: { url: '/a.png', alt: 'Image' }, caption: 'Caption' },
      { type: 'link', label: 'Catalog', url: '/catalog' },
    ] }
    const before = structuredClone(home)
    const result = renderHomeContent(home)!
    expect(home).toEqual(before)
    expect(result.hero).toEqual(home.hero)
    expect(result.blocks.map(b => b.type)).toEqual(['text', 'image', 'link'])
    const text = result.blocks[0]!
    expect('bodyHtml' in text && text.bodyHtml).toContain('<strong>Text</strong>')
    expect('bodyHtml' in text && text.bodyHtml).not.toContain('<script>')
    expect('text' in text && text.text).toBe(home.blocks[0]!.type === 'text' ? home.blocks[0]!.text : '')
    expect(result.blocks.slice(1)).toEqual(home.blocks.slice(1))
  })
})
