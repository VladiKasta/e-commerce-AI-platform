import { model } from "@medusajs/framework/utils"
import { entityTypes } from "../utils/paths"
export const UrlRedirect = model.define("url_redirect", {
  id: model.id({ prefix: "rdr" }).primaryKey(), from_path: model.text(), target_type: model.enum([...entityTypes]), target_id: model.text(),
  active: model.boolean().default(true), origin: model.enum(["manual", "automatic"]).default("manual"), comment: model.text().default(""),
}).indexes([{ on: ["from_path"], unique: true, name: "url_redirect_from_unique" }, { on: ["target_type", "target_id"], name: "url_redirect_target_idx" }])
