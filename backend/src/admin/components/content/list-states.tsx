import { useEffect } from "react"
import { Button, Heading, StatusBadge, Text } from "@medusajs/ui"

import type { ContentPublicationStatus } from "../../lib/content-api"

/**
 * Общие состояния списков и материалы редактора для разделов контента
 * (этап 7.7): loading/error/empty, индикатор публикации, индикатор
 * несохраненных изменений. Штатные компоненты @medusajs/ui; отдельной
 * дизайн-системы нет.
 */

export const ListLoading = ({ rows = 4 }: { rows?: number }) => (
  <div className="flex flex-col gap-y-1 px-6 py-4">
    {Array.from({ length: rows }, (_, row) => (
      <div key={row} className="h-9 animate-pulse rounded-md bg-ui-bg-subtle" />
    ))}
  </div>
)

export const ListError = ({
  message,
  onRetry,
}: {
  message: string
  onRetry: () => void
}) => (
  <div className="flex flex-col items-center gap-y-2 px-6 py-10">
    <Text className="text-ui-fg-subtle">Не удалось загрузить данные: {message}</Text>
    <Button variant="secondary" size="small" onClick={onRetry} data-testid="list-retry">
      Повторить
    </Button>
  </div>
)

export const ListEmpty = ({ message }: { message: string }) => (
  <div className="flex flex-col items-center gap-y-2 px-6 py-10">
    <Text className="text-ui-fg-subtle">{message}</Text>
  </div>
)

/** Индикатор статуса публикации (материалы: страницы, новости). */
export const PublicationBadge = ({
  status,
}: {
  status: ContentPublicationStatus
}) =>
  status === "published" ? (
    <StatusBadge color="green">Опубликовано</StatusBadge>
  ) : (
    <StatusBadge color="grey">Черновик</StatusBadge>
  )

/** Индикатор несохраненных изменений у кнопки сохранения. */
export const UnsavedBadge = () => (
  <Text size="xsmall" className="text-ui-fg-subtle" data-testid="unsaved-badge">
    Есть несохраненные изменения
  </Text>
)

/**
 * Предупреждение при закрытии/перезагрузке страницы с несохраненной формой:
 * до выгрузки документа браузер показывает штатный вопрос. Внутри SPA
 * навигация хост-роутера админки не блокируется (ограничение UI Routes —
 * задокументировано в docs/content-admin.md).
 */
export function useUnsavedChangesGuard(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) {
      return
    }
    const handler = (event: BeforeUnloadEvent): void => {
      event.preventDefault()
    }
    window.addEventListener("beforeunload", handler)
    return () => window.removeEventListener("beforeunload", handler)
  }, [dirty])
}

/** Заголовок раздела контента (единый для всех списков/форм). */
export const SectionHeading = ({
  title,
  description,
}: {
  title: string
  description: string
}) => (
  <div>
    <Heading level="h2">{title}</Heading>
    <Text className="text-ui-fg-subtle" size="small">
      {description}
    </Text>
  </div>
)
