import type { SiteSettings } from '#shared/types/content'
import type { CommerceQueryOptions } from '~/utils/commerce-query'
import { useContentQuery } from '~/utils/content-query'
export function useSiteSettings(options: CommerceQueryOptions = {}) {
	return useContentQuery<Record<string, never>, { settings: SiteSettings | null }>(
		'site-settings',
		{},
		options
	)
}
export type UseSiteSettingsReturn = ReturnType<typeof useSiteSettings>
