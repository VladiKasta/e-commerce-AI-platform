import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import {
  Button,
  Container,
  Drawer,
  IconButton,
  Input,
  Label,
  StatusBadge,
  Switch,
  Table,
  Text,
  Textarea,
  toast,
  usePrompt,
} from "@medusajs/ui"

import { contentApi } from "../../../lib/content-api"
import type { NewsCategoryRow } from "../../../lib/content-api"
import { SlugField } from "../../../components/content/slug-field"
import { FormField } from "../../../components/content/material-forms"
import {
  ListEmpty,
  ListError,
  ListLoading,
  SectionHeading,
} from "../../../components/content/list-states"

/**
 * UI Route: категории (рубрики) новостей (маршруты 77–79).
 * Список, создание/редактирование (Drawer), удаление с подтверждением.
 * Удаление непустой категории запрещает сервер (400 «Категория содержит
 * новости…») — сообщение показывается редактору; связанные новости не
 * удаляются. Порядок — числовое поле rank, видимость — флаг.
 */

interface CategoryFormState {
  slug: string
  title: string
  description: string
  rank: string
  isVisible: boolean
}

const emptyCategory: CategoryFormState = {
  slug: "",
  title: "",
  description: "",
  rank: "0",
  isVisible: true,
}

const NewsCategoriesPage = () => {
  const prompt = usePrompt()
  const queryClient = useQueryClient()
  const [createOpen, setCreateOpen] = useState(false)
  const [editing, setEditing] = useState<NewsCategoryRow | null>(null)

  const listQuery = useQuery({
    queryKey: ["content", "news-categories"],
    queryFn: () => contentApi.newsCategories.list(),
  })

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["content"] })
  }

  const deleteMutation = useMutation({
    mutationFn: (id: string) => contentApi.newsCategories.remove(id),
    onSuccess: () => {
      toast.success("Категория удалена")
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось удалить категорию", { description: error.message })
    },
  })

  const handleDelete = async (category: NewsCategoryRow): Promise<void> => {
    const confirmed = await prompt({
      title: "Удалить категорию?",
      description: `«${category.title}» будет удалена безвозвратно. Категория с новостями (включая черновики) не удаляется.`,
      confirmText: "Удалить",
      cancelText: "Отмена",
      variant: "danger",
    })
    if (confirmed) {
      deleteMutation.mutate(category.id)
    }
  }

  const rows = listQuery.data?.news_categories ?? []

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <SectionHeading
          title="Категории новостей"
          description="Рубрики рубрикатора витрины: порядок и видимость"
        />
        <Button size="small" onClick={() => setCreateOpen(true)}>
          Создать категорию
        </Button>
      </div>

      {listQuery.isLoading && <ListLoading />}
      {listQuery.isError && (
        <ListError
          message={(listQuery.error as Error).message}
          onRetry={() => void listQuery.refetch()}
        />
      )}
      {!listQuery.isLoading && !listQuery.isError && rows.length === 0 && (
        <ListEmpty message="Категорий пока нет. Создайте первую — например, «Акции»." />
      )}
      {!listQuery.isLoading && !listQuery.isError && rows.length > 0 && (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Название</Table.HeaderCell>
              <Table.HeaderCell>Slug</Table.HeaderCell>
              <Table.HeaderCell>Порядок</Table.HeaderCell>
              <Table.HeaderCell>Видимость</Table.HeaderCell>
              <Table.HeaderCell className="text-right">Действия</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {rows.map((category) => (
              <Table.Row key={category.id}>
                <Table.Cell>
                  <Text size="small" weight="plus">
                    {category.title}
                  </Text>
                  {category.description && (
                    <Text className="text-ui-fg-subtle" size="xsmall">
                      {category.description.slice(0, 80)}
                    </Text>
                  )}
                </Table.Cell>
                <Table.Cell>
                  <Text className="font-mono text-ui-fg-subtle" size="small">
                    {category.slug}
                  </Text>
                </Table.Cell>
                <Table.Cell>
                  <Text size="small">{category.rank}</Text>
                </Table.Cell>
                <Table.Cell>
                  {category.is_visible ? (
                    <StatusBadge color="green">Видимая</StatusBadge>
                  ) : (
                    <StatusBadge color="orange">Скрытая</StatusBadge>
                  )}
                </Table.Cell>
                <Table.Cell>
                  <div className="flex items-center justify-end gap-x-1">
                    <Button
                      variant="secondary"
                      size="small"
                      onClick={() => setEditing(category)}
                    >
                      Редактировать
                    </Button>
                    <IconButton
                      variant="transparent"
                      size="small"
                      className="text-ui-tag-red-text"
                      aria-label={`Удалить ${category.title}`}
                      disabled={deleteMutation.isPending}
                      onClick={() => void handleDelete(category)}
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

      <CategoryDrawer
        key={editing?.id ?? "create"}
        open={createOpen || editing !== null}
        category={editing}
        onClose={() => {
          setCreateOpen(false)
          setEditing(null)
        }}
        onSaved={invalidate}
      />

      <div className="px-6 py-3">
        <Text className="text-ui-fg-subtle" size="xsmall">
          Порядок — число (меньше = выше в рубрикаторе). Скрытая категория не
          выводится в публичном рубрикаторе; её новости остаются доступны по
          прямым ссылкам. Удаление непустой категории запрещено сервером.
        </Text>
      </div>
    </Container>
  )
}

// ── Drawer создания/редактирования категории ────────────────────────────────

const CategoryDrawer = ({
  open,
  category,
  onClose,
  onSaved,
}: {
  open: boolean
  category: NewsCategoryRow | null
  onClose: () => void
  onSaved: () => void
}) => {
  const [form, setForm] = useState<CategoryFormState>(() =>
    category === null
      ? emptyCategory
      : {
          slug: category.slug,
          title: category.title,
          description: category.description ?? "",
          rank: String(category.rank),
          isVisible: category.is_visible,
        }
  )
  const [validation, setValidation] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        slug: form.slug.trim(),
        title: form.title.trim(),
        description: form.description.trim() || null,
        rank: Number.parseInt(form.rank, 10) || 0,
        is_visible: form.isVisible,
      }
      return category === null
        ? contentApi.newsCategories.create(body)
        : contentApi.newsCategories.update(category.id, body)
    },
    onSuccess: () => {
      toast.success(category === null ? "Категория создана" : "Категория сохранена")
      onSaved()
      onClose()
    },
    onError: (error: Error) => {
      toast.error("Не удалось сохранить категорию", { description: error.message })
    },
  })

  const onPatch = (patch: Partial<CategoryFormState>): void => {
    setForm((current) => ({ ...current, ...patch }))
  }

  const submit = (): void => {
    if (!form.title.trim() || !form.slug.trim()) {
      setValidation("Укажите название и slug категории")
      return
    }
    setValidation(null)
    mutation.mutate()
  }

  return (
    <Drawer open={open} onOpenChange={onClose}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>
            {category === null ? "Новая категория" : `Категория «${category.title}»`}
          </Drawer.Title>
        </Drawer.Header>
        <Drawer.Body>
          <div className="flex flex-col gap-y-4">
            <FormField label="Название">
              <Input
                value={form.title}
                placeholder="Например: Акции и события"
                onChange={(event) => onPatch({ title: event.target.value })}
                data-testid="category-title"
              />
            </FormField>
            <SlugField
              value={form.slug}
              onChange={(slug) => onPatch({ slug })}
              suggestFrom={category === null ? form.title : null}
            />
            <FormField label="Описание" hint="Необязательно; показывается только в админке">
              <Textarea
                value={form.description}
                onChange={(event) => onPatch({ description: event.target.value })}
              />
            </FormField>
            <FormField label="Порядок" hint="Чем меньше число, тем выше категория в рубрикаторе">
              <Input
                type="number"
                className="w-24"
                value={form.rank}
                onChange={(event) => onPatch({ rank: event.target.value })}
              />
            </FormField>
            <div className="flex items-center gap-x-3">
              <Switch
                checked={form.isVisible}
                onCheckedChange={(checked) => onPatch({ isVisible: checked })}
              />
              <Label size="small">Видимая в публичном рубрикаторе</Label>
            </div>
            {validation && (
              <Text className="text-ui-tag-red-text" size="small">
                {validation}
              </Text>
            )}
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <div className="flex items-center justify-end gap-x-2">
            <Button variant="secondary" onClick={onClose}>
              Отмена
            </Button>
            <Button
              onClick={submit}
              isLoading={mutation.isPending}
              disabled={mutation.isPending}
            >
              {category === null ? "Создать" : "Сохранить"}
            </Button>
          </div>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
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

export default NewsCategoriesPage
