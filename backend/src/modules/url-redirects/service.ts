import { MedusaService } from "@medusajs/framework/utils"
import { UrlRedirect } from "./models/url-redirect"
import { UrlSnapshot } from "./models/url-snapshot"
export default class UrlRedirectsModuleService extends MedusaService({ UrlRedirect, UrlSnapshot }) {}
