import { model } from "@medusajs/framework/utils"
import { entityTypes } from "../utils/paths"
export const UrlSnapshot = model.define("url_snapshot", {
  id: model.id({ prefix: "urlstate" }).primaryKey(), entity_type: model.enum([...entityTypes]), entity_id: model.text(), path: model.text(),
}).indexes([{ on: ["entity_type", "entity_id"], unique: true, name: "url_snapshot_entity_unique" }, { on: ["path"], unique: true, name: "url_snapshot_path_unique" }])
