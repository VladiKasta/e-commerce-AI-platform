import type { UrlEntityType } from "../modules/url-redirects/utils/paths"
export type { UrlEntityType }
export interface UrlRedirectResolution { redirect: null | { from_path: string; location: string; status_code: 301 } }
export interface UrlRedirectInput { from_path: string; target_type: UrlEntityType; target_id: string; active?: boolean; comment?: string }
