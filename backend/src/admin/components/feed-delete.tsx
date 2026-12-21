import { Button, IconButton, toast, usePrompt } from "@medusajs/ui"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { adminFetch } from "../lib/admin-fetch"

export function FeedDelete({ id }: { id?: string }) {
  const { i18n } = useTranslation()
  const ru = i18n.language.startsWith("ru")
  const prompt = usePrompt()
  const cache = useQueryClient()
  const [busy, setBusy] = useState(false)
  const label = id
    ? (ru ? "Удалить уведомление" : "Delete notification")
    : (ru ? "Очистить все" : "Clear all")

  async function remove() {
    const confirmed = await prompt({
      title: id ? label + "?" : (ru ? "Удалить все личные уведомления?" : "Delete all personal notifications?"),
      description: ru
        ? "Файлы экспорта сохранятся. Восстановить уведомления нельзя."
        : "Export files will be kept. Deleted notifications cannot be restored.",
      variant: "danger",
      confirmText: ru ? "Удалить" : "Delete",
      cancelText: ru ? "Отмена" : "Cancel",
    })
    if (!confirmed) return
    setBusy(true)
    try {
      const result = await adminFetch<{ deleted: number }>("/admin/notifications/feed/delete", {
        method: "POST", body: id ? { id } : { all: true },
      })
      toast.success((ru ? "Удалено уведомлений: " : "Notifications deleted: ") + result.deleted)
    } catch {
      toast.error(ru ? "Не удалось удалить уведомления" : "Could not delete notifications")
    } finally {
      await cache.resetQueries({ queryKey: ["notification"] })
      setBusy(false)
    }
  }

  return id ? (
    <IconButton type="button" size="small" variant="transparent" title={label} aria-label={label}
      disabled={busy} onClick={remove}><svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M3 5h14M7 5V3h6v2M5 5l1 12h8l1-12M8.5 8v6m3-6v6" /></svg></IconButton>
  ) : (
    <Button type="button" size="small" variant="transparent" disabled={busy} onClick={remove}>
      {label}
    </Button>
  )
}
