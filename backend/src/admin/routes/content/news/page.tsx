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
 * UI Route: список новостей (маршруты 71, 75, 76).
 * Поиск, фильтры рубрики и статуса, пагинация, публикация/снятие, удаление.
 */

const PAGE_SIZE = 20

type StatusFilter = "all" | ContentPublicationStatus

const ContentNewsListPage = () => {
  const navigate = useNavigate()
  const prompt = usePrompt()
  const queryClient = useQueryClient()

  const [searchInput, setSearchInput] = useState("")
  const [q, setQ] = useState("")
  const [status, setStatus] = useState<StatusFilter>("all")
  const [categoryId, setCategoryId] = useState("all")
  const [offset, setOffset] = useState(0)

  const categoriesQuery = useQuery({
    queryKey: ["content", "news-categories"],
    queryFn: () => contentApi.newsCategories.list(),
  })

  const listQuery = useQuery({
    queryKey: ["content", "news", { q, status, categoryId, offset }],
    queryFn: () =>
      contentApi.news.list({
        q: q || undefined,
        status: status === "all" ? undefined : status,
        category_id: categoryId === "all" ? undefined : categoryId,
        limit: PAGE_SIZE,
        offset,
      }),
  })

  const categoryTitle = (id: string | null): string => {
    if (id === null) {
      return "—"
    }
    const category = categoriesQuery.data?.news_categories.find((row) => row.id === id)
    if (!category) {
      return "—"
    }
    return category.is_visible ? category.title : `${category.title} (скрытая)`
  }

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["content"] })
  }

  const publishMutation = useMutation({
    mutationFn: (id: string) => contentApi.news.publish(id),
    onSuccess: () => {
      toast.success("Новость опубликована — изменения видны на сайте")
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось опубликовать новость", { description: error.message })
    },
  })

  const unpublishMutation = useMutation({
    mutationFn: (id: string) => contentApi.news.unpublish(id),
    onSuccess: () => {
      toast.success("Новость снята с публикации")
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось снять новость с публикации", { description: error.message })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => contentApi.news.remove(id),
    onSuccess: () => {
      toast.success("Новость удалена")
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось удалить новость", { description: error.message })
    },
  })

  const handleUnpublish = async (id: string, title: string): Promise<void> => {
    const confirmed = await prompt({
      title: "Снять новость с публикации?",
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
      title: "Удалить новость?",
      description: `«${title}» будет удалена безвозвратно вместе с черновиком.`,
      confirmText: "Удалить",
      cancelText: "Отмена",
      variant: "danger",
    })
    if (confirmed) {
      deleteMutation.mutate(id)
    }
  }

  const rows = listQuery.data?.content_news ?? []
  const count = listQuery.data?.count ?? 0
  const categories = categoriesQuery.data?.news_categories ?? []

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <SectionHeading
          title="Новости"
          description="Новости и статьи витрины"
        />
        <Button size="small" onClick={() => navigate("/content/news/create")}>
          Создать новость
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
            placeholder="Поиск по заголовку или slug"
            onChange={(event) => setSearchInput(event.target.value)}
            data-testid="news-search"
          />
          <Button type="submit" variant="secondary" size="small">
            Найти
          </Button>
        </form>
        <Select
          value={categoryId}
          onValueChange={(value) => {
            setCategoryId(value)
            setOffset(0)
          }}
          data-testid="news-category-filter"
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            <Select.Item value="all">Все рубрики</Select.Item>
            {categories.map((category) => (
              <Select.Item key={category.id} value={category.id}>
                {category.is_visible ? category.title : `${category.title} (скрытая)`}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
        <Select
          value={status}
          onValueChange={(value) => {
            setStatus(value as StatusFilter)
            setOffset(0)
          }}
          data-testid="news-status-filter"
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
            q || status !== "all" || categoryId !== "all"
              ? "По заданным условиям новостей нет"
              : "Новостей пока нет. Создайте первую — например, анонс акции."
          }
        />
      )}

      {!listQuery.isLoading && !listQuery.isError && rows.length > 0 && (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Заголовок</Table.HeaderCell>
              <Table.HeaderCell>Рубрика</Table.HeaderCell>
              <Table.HeaderCell>Статус</Table.HeaderCell>
              <Table.HeaderCell>Публикация</Table.HeaderCell>
              <Table.HeaderCell>Обновлено</Table.HeaderCell>
              <Table.HeaderCell className="text-right">Действия</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((item) => (
              <Table.Row
                key={item.id}
                className="cursor-pointer"
                onClick={() => navigate(`/content/news/${item.id}`)}
              >
                <Table.Cell>
                  <div className="flex flex-col">
                    <Text size="small" weight="plus">
                      {item.title}
                    </Text>
                    <Text className="font-mono text-ui-fg-subtle" size="xsmall">
                      {item.slug}
                    </Text>
                  </div>
                </Table.Cell>
                <Table.Cell>
                  <Text size="small">{categoryTitle(item.category_id)}</Text>
                </Table.Cell>
                <Table.Cell>
                  <PublicationBadge status={item.status} />
                </Table.Cell>
                <Table.Cell>
                  <Text size="small">{formatDateTime(item.published_at)}</Text>
                </Table.Cell>
                <Table.Cell>
                  <Text size="small">{formatDateTime(item.updated_at)}</Text>
                </Table.Cell>
                <Table.Cell>
                  <div className="flex items-center justify-end gap-x-1">
                    {item.status === "published" ? (
                      <Button
                        variant="secondary"
                        size="small"
                        disabled={unpublishMutation.isPending}
                        onClick={(event) => {
                          event.stopPropagation()
                          void handleUnpublish(item.id, item.title)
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
                          publishMutation.mutate(item.id)
                        }}
                      >
                        Опубликовать
                      </Button>
                    )}
                    <IconButton
                      variant="transparent"
                      size="small"
                      className="text-ui-tag-red-text"
                      aria-label={`Удалить ${item.title}`}
                      disabled={deleteMutation.isPending}
                      onClick={(event) => {
                        event.stopPropagation()
                        void handleDelete(item.id, item.title)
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
          pageIndex={Math.floor(offset / PAGE_SIZE)}
          pageCount={Math.ceil(count / PAGE_SIZE)}
          canPreviousPage={offset > 0}
          canNextPage={offset + PAGE_SIZE < count}
          previousPage={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          nextPage={() => setOffset(offset + PAGE_SIZE)}
          translations={{
            of: "из",
            results: "новостей",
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

export default ContentNewsListPage
