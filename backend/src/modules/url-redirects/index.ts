import { Module } from "@medusajs/framework/utils"
import UrlRedirectsModuleService from "./service"
export const URL_REDIRECTS_MODULE = "url_redirects"
export default Module(URL_REDIRECTS_MODULE, { service: UrlRedirectsModuleService })
export { UrlRedirectsModuleService }
