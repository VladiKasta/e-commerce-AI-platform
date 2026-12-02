import { model } from "@medusajs/framework/utils"
export const StoreForm = model.define("store_form", {
  id: model.id({ prefix: "frm" }).primaryKey(),
  slug: model.text(), title: model.text(), description: model.text().default(""),
  active: model.boolean().default(false), success_message: model.text().default("Спасибо! Ответ сохранен."),
  fields: model.json(), consent: model.json(), notification_recipients: model.json(),
  confirmation_email_field: model.text().nullable(),
}).indexes([{ on: ["slug"], unique: true, name: "store_form_slug_unique" }])
