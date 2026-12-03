import { computed, toValue, type MaybeRefOrGetter } from "vue"
import { useRuntimeConfig, useRoute } from "#app"
import { resolveSeoContent, type SeoContentInput } from "~/utils/seo-content"
import { useSiteSettings } from "./useSiteSettings"
export function useSeoContent() {
  const config = useRuntimeConfig()
  const route = useRoute()
  const settings = useSiteSettings()
  function compose(input: MaybeRefOrGetter<SeoContentInput>) {
    const meta = computed(() => resolveSeoContent({ ...toValue(input), path: toValue(input).path ?? route.path, global: toValue(input).global ?? settings.data.value?.settings?.seo }, config.public.siteUrl))
    useHead(() => ({ title: meta.value.title, titleTemplate: null,
      meta: [
        { name: "description", content: meta.value.description }, { name: "robots", content: meta.value.robots },
        { property: "og:type", content: "website" }, { property: "og:url", content: meta.value.canonicalUrl }, { property: "og:title", content: meta.value.title }, { property: "og:description", content: meta.value.description },
        { property: "og:image", content: meta.value.ogImage?.url }, { property: "og:image:alt", content: meta.value.ogImage?.alt },
      ], link: meta.value.canonicalUrl ? [{ rel: "canonical", href: meta.value.canonicalUrl }] : [],
    }))
    return meta
  }
  return { compose }
}
export type UseSeoContentReturn = ReturnType<typeof useSeoContent>
