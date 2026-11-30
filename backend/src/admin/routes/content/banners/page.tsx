import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  Button,
  Container,
  IconButton,
  Input,
  Select,
  StatusBadge,
  Table,
  Text,
  toast,
  usePrompt,
} from "@medusajs/ui"

import { contentApi } from "../../../lib/content-api"
import {
  BANNER_STATE_LABELS,
  computeBannerState,
  formatDateTime,
} from "../../../lib/content-form-utils"
import {
  ListEmpty,
  ListError,
  ListLoading,
  SectionHeading,
} from "../../../components/content/list-states"

/**
 * UI Route: список баннеров (маршруты 80, 82). Фильтры placement и
 * активности, поиск; вычисляемое состояние (активен/запланирован/завершен/
 * отключен) — представление, а не поле БД (задание 7.7 §8).
 */

const PAGE_SIZE = 20

const BannerStateBadge = ({
  banner,
}: {
  banner: { is_active: boolean; starts_at: string | null; ends_at: string | null }
}) => {
  const state = computeBannerState(banner)
  const color = state === "active" ? "green" : state === "scheduled" ? "orange" : state === "finished" ? "grey" : "red"
  return <StatusBadge color={color}>{BANNER_STATE_LABELS[state]}</StatusBadge>
}

const ContentBannersListPage = () => {
  const navigate = useNavigate()
  const prompt = usePrompt()
  const queryClient = useQueryClient()

  const [searchInput, setSearchInput] = useState("")
  const [q, setQ] = useState("")
  const [placement, setPlacement] = useState("all")
  const [activity, setActivity] = useState("all")
  const [offset, setOffset] = useState(0)

  const listQuery = useQuery({
    queryKey: ["content", "banners", { q, placement, activity, offset }],
    queryFn: () =>
      contentApi.banners.list({
        q: q || undefined,
        placement: placement === "all" ? undefined : (placement as never),
        is_active: activity === "all" ? undefined : activity === "active",
        limit: PAGE_SIZE,
        offset,
      }),
  })

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["content"] })
  }

  const deleteMutation = useMutation({
    mutationFn: (id: string) => contentApi.banners.remove(id),
    onSuccess: () => {
      toast.success("Баннер удален")
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось удалить баннер", { description: error.message })
    },
  })

  const handleDelete = async (id: string, title: string): Promise<void> => {
    const confirmed = await prompt({
      title: "Удалить баннер?",
      description: `«${title || id}» будет удален безвозвратно.`,
      confirmText: "Удалить",
      cancelText: "Отмена",
      variant: "danger",
    })
    if (confirmed) {
      deleteMutation.mutate(id)
    }
  }

  const rows = listQuery.data?.banners ?? []
  const count = listQuery.data?.count ?? 0

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <SectionHeading
          title="Баннеры"
          description="Баннеры витрины со расписанием показа"
        />
        <Button size="small" onClick={() => navigate("/content/banners/create")}>
          Создать баннер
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
            placeholder="Поиск по slug"
            onChange={(event) => setSearchInput(event.target.value)}
            data-testid="banners-search"
          />
          <Button type="submit" variant="secondary" size="small">
            Найти
          </Button>
        </form>
        <Select
          value={placement}
          onValueChange={(value) => {
            setPlacement(value)
            setOffset(0)
          }}
          data-testid="banners-placement-filter"
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            <Select.Item value="all">Все слоты</Select.Item>
            <Select.Item value="home-top">home-top (главная)</Select.Item>
          </Select.Content>
        </Select>
        <Select
          value={activity}
          onValueChange={(value) => {
            setActivity(value)
            setOffset(0)
          }}
          data-testid="banners-activity-filter"
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            <Select.Item value="all">Все баннеры</Select.Item>
            <Select.Item value="active">Включенные</Select.Item>
            <Select.Item value="inactive">Отключенные</Select.Item>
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
            q || placement !== "all" || activity !== "all"
              ? "По заданным условиям баннеров нет"
              : "Баннеров пока нет. Создайте первый для главной страницы."
          }
        />
      )}
      {!listQuery.isLoading && !listQuery.isError && rows.length > 0 && (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Баннер</Table.HeaderCell>
              <Table.HeaderCell>Состояние</Table.HeaderCell>
              <Table.HeaderCell>Расписание</Table.HeaderCell>
              <Table.HeaderCell>Порядок</Table.HeaderCell>
              <Table.HeaderCell className="text-right">Действия</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((banner) => (
              <Table.Row
                key={banner.id}
                className="cursor-pointer"
                onClick={() => navigate(`/content/banners/${banner.id}`)}
              >
                <Table.Cell>
                  <div className="flex flex-col">
                    <Text size="small" weight="plus">
                      {banner.title ?? banner.slug}
                    </Text>
                    <Text className="font-mono text-ui-fg-subtle" size="xsmall">
                      {banner.slug} · {banner.placement}
                    </Text>
                  </div>
                </Table.Cell>
                <Table.Cell>
                  <BannerStateBadge banner={banner} />
                </Table.Cell>
                <Table.Cell>
                  <Text size="small">
                    {banner.starts_at || banner.ends_at
                      ? `${formatDateTime(banner.starts_at)} — ${formatDateTime(banner.ends_at)}`
                      : "без расписания"}
                  </Text>
                </Table.Cell>
                <Table.Cell>
                  <Text size="small">{banner.sort_order}</Text>
                </Table.Cell>
                <Table.Cell>
                  <div className="flex items-center justify-end gap-x-1">
                    <Button
                      variant="secondary"
                      size="small"
                      onClick={(event) => {
                        event.stopPropagation()
                        navigate(`/content/banners/${banner.id}`)
                      }}
                    >
                      Редактировать
                    </Button>
                    <IconButton
                      variant="transparent"
                      size="small"
                      className="text-ui-tag-red-text"
                      aria-label={`Удалить ${banner.title ?? banner.slug}`}
                      disabled={deleteMutation.isPending}
                      onClick={(event) => {
                        event.stopPropagation()
                        void handleDelete(banner.id, banner.title ?? banner.slug)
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
            results: "баннеров",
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

export default ContentBannersListPage
