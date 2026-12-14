import type { HomeContent } from '#shared/types/content'
import { renderMarkdown } from './render-markdown'

/** Presentation only: preserve the domain DTO and materialize safe HTML beside Markdown. */
export function renderHomeContent(home: HomeContent | null) {
  return home === null ? null : {
    ...home,
    blocks: home.blocks.map(block => block.type === 'text'
      ? { ...block, bodyHtml: renderMarkdown(block.text) }
      : block),
  }
}
