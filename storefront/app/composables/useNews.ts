import { computed, toValue, type MaybeRefOrGetter } from "vue"
import type { ContentArticleResponse, NewsArticle, NewsCategory, PaginatedContent } from "#shared/types/content"
import { useContentQuery } from "~/utils/content-query"
import type { CommerceQueryOptions } from "~/utils/commerce-query"
export interface NewsListQuery { limit?: number; offset?: number; category?: string }
export function useNews() {
  return {
    getArticle: (slug: MaybeRefOrGetter<string>, options: CommerceQueryOptions = {}) => useContentQuery<Record<string, never>, ContentArticleResponse>(computed(() => `news/${encodeURIComponent(toValue(slug))}`), {}, options),
    list: (params: MaybeRefOrGetter<NewsListQuery> = {}, options: CommerceQueryOptions = {}) => useContentQuery<NewsListQuery, PaginatedContent<NewsArticle>>("news", params, options),
    categories: (options: CommerceQueryOptions = {}) => useContentQuery<Record<string, never>, { categories: NewsCategory[] }>("news-categories", {}, options),
  }
}
export type UseNewsReturn = ReturnType<typeof useNews>
