import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Button,
  Container,
  IconButton,
  Input,
  Select,
  Table,
  Text,
  toast,
  usePrompt,
} from "@medusajs/ui"

import { contentApi } from "../../../lib/content-api"
import type { ContentPublicationStatus } from "../../../lib/content-api"
import { formatDateTime } from "../../../lib/content-form-utils"
import {
  ListEmpty,
  ListError,
  ListLoading,
  PublicationBadge,
  SectionHeading,
} from "../../../components/content/list-states"

/**
 * UI Route: список информационных страниц (маршруты 65, 69, 70).
 * Поиск по названию, фильтр статуса, пагинация, публикация/снятие,
 * удаление с подтверждением. Бизнес-правила — на сервере (7.5).
 */

const PAGE_SIZE = 20
const CONTENT_KEY = ["content"] as const

type StatusFilter = "all" | ContentPublicationStatus

const ContentPagesListPage = () => {
  const navigate = useNavigate()
  const prompt = usePrompt()
  const queryClient = useQueryClient()

  const [searchInput, setSearchInput] = useState("")
  const [q, setQ] = useState("")
  const [status, setStatus] = useState<StatusFilter>("all")
  const [offset, setOffset] = useState(0)

  const listQuery = useQuery({
    queryKey: ["content", "pages", { q, status, offset }],
    queryFn: () =>
      contentApi.pages.list({
        q: q || undefined,
        status: status === "all" ? undefined : status,
        limit: PAGE_SIZE,
        offset,
      }),
  })

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: CONTENT_KEY })
  }

  const publishMutation = useMutation({
    mutationFn: (id: string) => contentApi.pages.publish(id),
    onSuccess: () => {
      toast.success("Страница опубликована — изменения видны на сайте")
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось опубликовать страницу", { description: error.message })
    },
  })

  const unpublishMutation = useMutation({
    mutationFn: (id: string) => contentApi.pages.unpublish(id),
    onSuccess: () => {
      toast.success("Страница снята с публикации")
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось снять страницу с публикации", { description: error.message })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => contentApi.pages.remove(id),
    onSuccess: () => {
      toast.success("Страница удалена")
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось удалить страницу", { description: error.message })
    },
  })

  const handleUnpublish = async (id: string, title: string): Promise<void> => {
    const confirmed = await prompt({
      title: "Снять страницу с публикации?",
      description: `«${title}» пропадет с витрины сразу. Черновик сохранится, дата первой публикации не сбросится.`,
      confirmText: "Снять с публикации",
      cancelText: "Отмена",
      variant: "danger",
    })
    if (confirmed) {
      unpublishMutation.mutate(id)
    }
  }

  const handleDelete = async (id: string, title: string): Promise<void> => {
    const confirmed = await prompt({
      title: "Удалить страницу?",
      description: `«${title}» будет удалена безвозвратно вместе с черновиком.`,
      confirmText: "Удалить",
      cancelText: "Отмена",
      variant: "danger",
    })
    if (confirmed) {
      deleteMutation.mutate(id)
    }
  }

  const rows = listQuery.data?.content_pages ?? []
  const count = listQuery.data?.count ?? 0
  const pageIndex = Math.floor(offset / PAGE_SIZE)

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <SectionHeading
          title="Страницы"
          description="Информационные страницы витрины"
        />
        <Button size="small" onClick={() => navigate("/content/pages/create")}>
          Создать страницу
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-6 py-3">
        <form
          className="flex items-center gap-x-2"
          onSubmit={(event) => {
            event.preventDefault()
            setOffset(0)
            setQ(searchInput.trim())
          }}
        >
          <Input
            className="w-64"
            value={searchInput}
            placeholder="Поиск по названию или slug"
            onChange={(event) => setSearchInput(event.target.value)}
            data-testid="pages-search"
          />
          <Button type="submit" variant="secondary" size="small">
            Найти
          </Button>
        </form>
        <Select
          value={status}
          onValueChange={(value) => {
            setStatus(value as StatusFilter)
            setOffset(0)
          }}
          data-testid="pages-status-filter"
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            <Select.Item value="all">Все статусы</Select.Item>
            <Select.Item value="published">Опубликованные</Select.Item>
            <Select.Item value="draft">Черновики</Select.Item>
          </Select.Content>
        </Select>
      </div>

      {listQuery.isLoading && <ListLoading />}

      {listQuery.isError && (
        <ListError
          message={(listQuery.error as Error).message}
          onRetry={() => void listQuery.refetch()}
        />
      )}

      {!listQuery.isLoading && !listQuery.isError && rows.length === 0 && (
        <ListEmpty
          message={
            q || status !== "all"
              ? "По заданным условиям страниц нет"
              : "Страниц пока нет. Создайте первую — например, «О компании»."
          }
        />
      )}

      {!listQuery.isLoading && !listQuery.isError && rows.length > 0 && (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Название</Table.HeaderCell>
              <Table.HeaderCell>Статус</Table.HeaderCell>
              <Table.HeaderCell>Публикация</Table.HeaderCell>
              <Table.HeaderCell>Обновлено</Table.HeaderCell>
              <Table.HeaderCell className="text-right">Действия</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((page) => (
              <Table.Row
                key={page.id}
                className="cursor-pointer"
                onClick={() => navigate(`/content/pages/${page.id}`)}
              >
                <Table.Cell>
                  <div className="flex flex-col">
                    <Text size="small" weight="plus">
                      {page.title}
                    </Text>
                    <Text className="font-mono text-ui-fg-subtle" size="xsmall">
                      {page.slug}
                    </Text>
                  </div>
                </Table.Cell>
                <Table.Cell>
                  <PublicationBadge status={page.status} />
                </Table.Cell>
                <Table.Cell>
                  <Text size="small">{formatDateTime(page.published_at)}</Text>
                </Table.Cell>
                <Table.Cell>
                  <Text size="small">{formatDateTime(page.updated_at)}</Text>
                </Table.Cell>
                <Table.Cell>
                  <div className="flex items-center justify-end gap-x-1">
                    {page.status === "published" ? (
                      <Button
                        variant="secondary"
                        size="small"
                        disabled={unpublishMutation.isPending}
                        onClick={(event) => {
                          event.stopPropagation()
                          void handleUnpublish(page.id, page.title)
                        }}
                      >
                        Снять
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="small"
                        disabled={publishMutation.isPending}
                        onClick={(event) => {
                          event.stopPropagation()
                          publishMutation.mutate(page.id)
                        }}
                      >
                        Опубликовать
                      </Button>
                    )}
                    <IconButton
                      variant="transparent"
                      size="small"
                      className="text-ui-tag-red-text"
                      aria-label={`Удалить ${page.title}`}
                      disabled={deleteMutation.isPending}
                      onClick={(event) => {
                        event.stopPropagation()
                        void handleDelete(page.id, page.title)
                      }}
                    >
                      <TrashIcon />
                    </IconButton>
                  </div>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      )}

      {count > PAGE_SIZE && (
        <Table.Pagination
          count={count}
          pageSize={PAGE_SIZE}
          pageIndex={pageIndex}
          pageCount={Math.ceil(count / PAGE_SIZE)}
          canPreviousPage={offset > 0}
          canNextPage={offset + PAGE_SIZE < count}
          previousPage={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          nextPage={() => setOffset(offset + PAGE_SIZE)}
          translations={{
            of: "из",
            results: "страниц",
            pages: "стр.",
            prev: "Назад",
            next: "Вперед",
          }}
        />
      )}
    </Container>
  )
}

const TrashIcon = () => (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    width="16"
    height="16"
    aria-hidden="true"
  >
    <path d="M4 6h12M8 6V4.5A.5.5 0 0 1 8.5 4h3a.5.5 0 0 1 .5.5V6m-7 0 .7 9.1a1 1 0 0 0 1 .9h5.6a1 1 0 0 0 1-.9L15.3 6M8.5 9v4M11.5 9v4" />
  </svg>
)

export default ContentPagesListPage
