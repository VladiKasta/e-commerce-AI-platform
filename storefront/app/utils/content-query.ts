import { computed, toValue, type MaybeRefOrGetter } from "vue"
import { createError, useAsyncData, useRequestFetch } from "#app"
import type { ContentErrorKind } from "#shared/types/content"
import { commerceQueryKey, type CommerceQueryOptions } from "./commerce-query"
export interface ContentQueryError { kind: ContentErrorKind; statusCode: number; code: string; message: string }
export function useContentQuery<P, T>(path: MaybeRefOrGetter<string>, params: MaybeRefOrGetter<P>, options: CommerceQueryOptions = {}) {
  const request = useRequestFetch()
  const key = computed(() => commerceQueryKey(`content:${options.key ?? "source"}`, { path: toValue(path), query: toValue(params) }))
  return useAsyncData<T, ContentQueryError>(key, async (_app, { signal }) => {
    try { const response = await request.raw<T>(`/api/content/${toValue(path)}`, { query: toValue(params) as Record<string, unknown>, signal }); return response._data as T }
    catch (cause) {
      const failure = (cause as { data?: { data?: ContentQueryError } })?.data?.data
      throw createError({ statusCode: failure?.statusCode ?? 503, message: failure?.message ?? "Content source unavailable",
        data: failure ?? { kind: "unavailable", code: "content_unavailable", statusCode: 503, message: "Content source unavailable" } })
    }
  }, { lazy: options.lazy, immediate: options.immediate, dedupe: "cancel" })
}
