import { MedusaError } from "@medusajs/framework/utils"
import { resolve } from "node:path"

// Dashboard 2.23 has no widget zone inside the notification drawer.
// Apply only to the Vite module in memory and fail visibly on incompatible upgrades.
export function feedAdminPlugin() {
  return {
    name: "admin-feed-actions",
    transform(code: string, id: string) {
      if (!id.includes("/@medusajs/dashboard/dist/") || !code.includes("notificationsLastReadAt")) return
      const start = code.indexOf("var Notifications =")
      const end = code.indexOf("var NotificationsEmptyState =", start)
      const drawer = code.slice(start, end)
      const header = /([\w$]+)\(Drawer\.Description, \{ className: "sr-only", children: \w+\("notifications\.accessibility\.description"\) \}\)/
      const row = /([\w$]+)\("div", \{ className: "align-center flex items-center justify-center gap-2", children: \[/
      if (start < 0 || end < 0 || !header.test(drawer) || !row.test(drawer)) {
        throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Check Medusa Dashboard notification drawer compatibility")
      }
      const jsx = drawer.match(header)?.[1]
      const updated = drawer
        .replace(header, "$&, $1(FeedDelete, {})")
        .replace(row, `$& notification.to && ${jsx}(FeedDelete, { id: notification.id }),`)
      const component = resolve(process.cwd(), "src/admin/components/feed-delete.tsx")
      return `import { FeedDelete } from ${JSON.stringify(component)};\n` +
        code.slice(0, start) + updated + code.slice(end)
    },
  }
}
