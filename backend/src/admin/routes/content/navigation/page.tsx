import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import {
  Button,
  Container,
  Drawer,
  IconButton,
  Input,
  Label,
  Select,
  StatusBadge,
  Switch,
  Text,
  toast,
  usePrompt,
} from "@medusajs/ui"

import { contentApi } from "../../../lib/content-api"
import type { NavigationItemRow } from "../../../lib/content-api"
import { buildNavigationTree, planSiblingMove } from "../../../lib/content-form-utils"
import type { NavigationTreeNode } from "../../../lib/content-form-utils"
import { FormField } from "../../../components/content/material-forms"
import {
  ListEmpty,
  ListError,
  ListLoading,
  SectionHeading,
} from "../../../components/content/list-states"

/**
 * UI Route: навигация сайта (маршруты 85–88) — меню шапки и подвала.
 * Дерево (один уровень вложенности), порядок кнопками вверх/вниз,
 * видимость, выбор родителя. Сервер — источник истины по структуре
 * (циклы, совместимость меню, родитель с детьми); drag-and-drop нет —
 * простого управления порядком достаточно (задание 7.7 §10).
 */

interface ItemFormState {
  location: string
  label: string
  url: string
  sortOrder: string
  isVisible: boolean
  parentId: string
}

const NavigationPage = () => {
  const prompt = usePrompt()
  const queryClient = useQueryClient()
  const [createFor, setCreateFor] = useState<{ location: string; parentId: string } | null>(null)
  const [editing, setEditing] = useState<NavigationItemRow | null>(null)

  const listQuery = useQuery({
    queryKey: ["content", "navigation"],
    queryFn: () => contentApi.navigation.list(),
  })

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["content"] })
  }

  const deleteMutation = useMutation({
    mutationFn: (id: string) => contentApi.navigation.remove(id),
    onSuccess: () => {
      toast.success("Пункт меню удален")
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось удалить пункт", { description: error.message })
    },
  })

  const handleDelete = async (item: NavigationItemRow): Promise<void> => {
    const confirmed = await prompt({
      title: "Удалить пункт меню?",
      description: `«${item.label}» будет удален. Пункт с подпунктами не удаляется — сервер отклонит операцию.`,
      confirmText: "Удалить",
      cancelText: "Отмена",
      variant: "danger",
    })
    if (confirmed) {
      deleteMutation.mutate(item.id)
    }
  }

  const items = listQuery.data?.navigation_items ?? []
  const byLocation = (location: string): NavigationItemRow[] =>
    items.filter((item) => item.location === location)

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <SectionHeading
          title="Навигация"
          description="Меню шапки и подвала витрины: пункты, вложенность, порядок"
        />
      </div>

      {listQuery.isLoading && <ListLoading />}
      {listQuery.isError && (
        <ListError
          message={(listQuery.error as Error).message}
          onRetry={() => void listQuery.refetch()}
        />
      )}

      {!listQuery.isLoading && !listQuery.isError && (
        <>
          {(["header", "footer"] as const).map((location) => (
            <MenuSection
              key={location}
              location={location}
              items={byLocation(location)}
              onAdd={() => setCreateFor({ location, parentId: "" })}
              onAddChild={(parentId) => setCreateFor({ location, parentId })}
              onEdit={(item) => setEditing(item)}
              onDelete={(item) => void handleDelete(item)}
              onSaved={invalidate}
            />
          ))}
        </>
      )}

      <ItemDrawer
        key={editing?.id ?? createFor?.parentId ?? "create"}
        open={createFor !== null || editing !== null}
        location={createFor?.location ?? editing?.location ?? "header"}
        presetParentId={createFor?.parentId ?? ""}
        item={editing}
        allItems={items}
        onClose={() => {
          setCreateFor(null)
          setEditing(null)
        }}
        onSaved={invalidate}
      />
    </Container>
  )
}

// ── Секция одного меню ──────────────────────────────────────────────────────

const MENU_TITLES: Record<string, string> = {
  header: "Меню шапки (header)",
  footer: "Меню подвала (footer)",
}

const MenuSection = ({
  location,
  items,
  onAdd,
  onAddChild,
  onEdit,
  onDelete,
  onSaved,
}: {
  location: string
  items: NavigationItemRow[]
  onAdd: () => void
  onAddChild: (parentId: string) => void
  onEdit: (item: NavigationItemRow) => void
  onDelete: (item: NavigationItemRow) => void
  onSaved: () => void
}) => {
  const tree = buildNavigationTree(items)
  const busy = useMoveOrder(items, onSaved)

  return (
    <div className="flex flex-col gap-y-3 px-6 py-4">
      <div className="flex items-center justify-between">
        <Text size="large" weight="plus">
          {MENU_TITLES[location]}
        </Text>
        <Button variant="secondary" size="small" onClick={onAdd}>
          Добавить пункт
        </Button>
      </div>
      {items.length === 0 ? (
        <Text className="text-ui-fg-subtle" size="small">
          Меню пусто — добавьте первый пункт.
        </Text>
      ) : (
        <div className="flex flex-col gap-y-1">
          {tree.map((node, index) => (
            <NavigationRow
              key={node.item.id}
              node={node}
              index={index}
              total={tree.length}
              depth={0}
              onAddChild={onAddChild}
              onEdit={onEdit}
              onDelete={onDelete}
              onMove={(itemId, direction) => void busy(itemId, direction)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/** Хук перемещения: план перестановки сортировок + последовательные обновления. */
function useMoveOrder(
  items: NavigationItemRow[],
  onSaved: () => void
): (itemId: string, direction: "up" | "down") => Promise<void> {
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)

  const move = async (itemId: string, direction: "up" | "down"): Promise<void> => {
    const item = items.find((row) => row.id === itemId)
    if (!item || pending) {
      return
    }
    const siblings = items
      .filter((row) => row.parent_id === item.parent_id && row.location === item.location)
      .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id))
    const index = siblings.findIndex((row) => row.id === itemId)
    const plan = planSiblingMove(
      siblings.map((row) => row.sort_order),
      index,
      direction
    )
    if (plan === null) {
      return
    }
    setPending(true)
    try {
      for (const change of plan) {
        await contentApi.navigation.update(siblings[change.index].id, {
          sort_order: change.order,
        })
      }
      toast.success("Порядок пунктов обновлен")
      onSaved()
      void queryClient.invalidateQueries({ queryKey: ["content"] })
    } catch (error) {
      toast.error("Не удалось изменить порядок", {
        description: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setPending(false)
    }
  }

  return move
}

const NavigationRow = ({
  node,
  index,
  total,
  depth,
  onAddChild,
  onEdit,
  onDelete,
  onMove,
}: {
  node: NavigationTreeNode<NavigationItemRow>
  index: number
  total: number
  depth: number
  onAddChild: (parentId: string) => void
  onEdit: (item: NavigationItemRow) => void
  onDelete: (item: NavigationItemRow) => void
  onMove: (itemId: string, direction: "up" | "down") => void
}) => {
  const item = node.item
  const canHaveChildren = depth === 0
  return (
    <div className="flex flex-col">
      <div
        className="flex items-center gap-x-3 rounded-md px-2 py-1.5 hover:bg-ui-bg-subtle"
        style={{ marginLeft: `${depth * 24}px` }}
        data-testid="navigation-row"
      >
        <div className="flex min-w-0 flex-1 flex-col">
          <Text size="small" weight="plus">
            {item.label}
            {!item.is_visible && (
              <span className="text-ui-fg-subtle"> · скрытый</span>
            )}
          </Text>
          <Text className="truncate font-mono text-ui-fg-subtle" size="xsmall">
            {item.url}
          </Text>
        </div>
        <StatusBadge color={item.is_visible ? "green" : "grey"}>
          {item.is_visible ? "Виден" : "Скрыт"}
        </StatusBadge>
        <div className="flex items-center gap-x-1">
          <IconButton
            variant="transparent"
            size="small"
            aria-label={`Переместить «${item.label}» вверх`}
            disabled={index === 0}
            onClick={() => onMove(item.id, "up")}
          >
            <ArrowIcon direction="up" />
          </IconButton>
          <IconButton
            variant="transparent"
            size="small"
            aria-label={`Переместить «${item.label}» вниз`}
            disabled={index === total - 1}
            onClick={() => onMove(item.id, "down")}
          >
            <ArrowIcon direction="down" />
          </IconButton>
          {canHaveChildren && (
            <Button variant="transparent" size="small" onClick={() => onAddChild(item.id)}>
              + подпункт
            </Button>
          )}
          <Button variant="transparent" size="small" onClick={() => onEdit(item)}>
            Изменить
          </Button>
          <IconButton
            variant="transparent"
            size="small"
            className="text-ui-tag-red-text"
            aria-label={`Удалить «${item.label}»`}
            onClick={() => onDelete(item)}
          >
            <TrashIcon />
          </IconButton>
        </div>
      </div>
      {node.children.length > 0 && (
        <div className="flex flex-col gap-y-1">
          {node.children.map((child, childIndex) => (
            <NavigationRow
              key={child.item.id}
              node={child}
              index={childIndex}
              total={node.children.length}
              depth={depth + 1}
              onAddChild={onAddChild}
              onEdit={onEdit}
              onDelete={onDelete}
              onMove={onMove}
            />
          ))}
        </div>
      )}
    </div>
  )
}

// ── Drawer пункта меню ──────────────────────────────────────────────────────

const ItemDrawer = ({
  open,
  location,
  presetParentId,
  item,
  allItems,
  onClose,
  onSaved,
}: {
  open: boolean
  location: string
  presetParentId: string
  item: NavigationItemRow | null
  allItems: NavigationItemRow[]
  onClose: () => void
  onSaved: () => void
}) => {
  const [form, setForm] = useState<ItemFormState>(() => ({
    location: item?.location ?? location,
    label: item?.label ?? "",
    url: item?.url ?? "",
    sortOrder: String(item?.sort_order ?? 0),
    isVisible: item?.is_visible ?? true,
    parentId: item?.parent_id ?? presetParentId,
  }))
  const [validation, setValidation] = useState<string | null>(null)

  // Родитель — корневой пункт ТОГО ЖЕ меню, не сам пункт (задание 7.7 §10);
  // перенос в несовместимое меню и уровни проверяет сервер.
  const parentOptions = allItems.filter(
    (row) =>
      row.location === form.location &&
      row.parent_id === null &&
      row.id !== item?.id
  )

  const mutation = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        location: form.location,
        label: form.label.trim(),
        url: form.url.trim(),
        sort_order: Number.parseInt(form.sortOrder, 10) || 0,
        is_visible: form.isVisible,
      }
      /**
       * Контракт 7.5: создание принимает parent_id только строкой
       * (null не входит в create-схему); обновление — null снимает родителя.
       */
      if (item === null) {
        if (form.parentId !== "") {
          body.parent_id = form.parentId
        }
      } else {
        body.parent_id = form.parentId === "" ? null : form.parentId
      }
      return item === null
        ? contentApi.navigation.create(body)
        : contentApi.navigation.update(item.id, body)
    },
    onSuccess: () => {
      toast.success(item === null ? "Пункт меню создан" : "Пункт меню сохранен")
      onSaved()
      onClose()
    },
    onError: (error: Error) => {
      toast.error("Не удалось сохранить пункт", { description: error.message })
    },
  })

  const onPatch = (patch: Partial<ItemFormState>): void => {
    setForm((current) => ({ ...current, ...patch }))
  }

  const submit = (): void => {
    if (!form.label.trim() || !form.url.trim()) {
      setValidation("Укажите название и URL пункта")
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
            {item === null ? "Новый пункт меню" : `Пункт «${item.label}»`}
          </Drawer.Title>
        </Drawer.Header>
        <Drawer.Body>
          <div className="flex flex-col gap-y-4">
            <FormField label="Расположение">
              <Select
                value={form.location}
                onValueChange={(value) => {
                  onPatch({ location: value, parentId: "" })
                }}
                disabled={item !== null && (item.parent_id !== null || allItems.some((row) => row.parent_id === item.id))}
                data-testid="navigation-location"
              >
                <Select.Trigger>
                  <Select.Value />
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="header">Шапка (header)</Select.Item>
                  <Select.Item value="footer">Подвал (footer)</Select.Item>
                </Select.Content>
              </Select>
            </FormField>
            <FormField label="Название">
              <Input
                value={form.label}
                placeholder="Например: Каталог"
                onChange={(event) => onPatch({ label: event.target.value })}
                data-testid="navigation-label"
              />
            </FormField>
            <FormField label="URL" hint="/catalog или https://…">
              <Input
                value={form.url}
                onChange={(event) => onPatch({ url: event.target.value })}
                data-testid="navigation-url"
              />
            </FormField>
            <FormField label="Родительский пункт" hint="Необязательно: подпункт того же меню (только один уровень)">
              <Select
                value={form.parentId === "" ? "none" : form.parentId}
                onValueChange={(value) => onPatch({ parentId: value === "none" ? "" : value })}
                data-testid="navigation-parent"
              >
                <Select.Trigger>
                  <Select.Value />
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="none">— верхний уровень —</Select.Item>
                  {parentOptions.map((row) => (
                    <Select.Item key={row.id} value={row.id}>
                      {row.label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            </FormField>
            <FormField label="Порядок" hint="Чем меньше число, тем выше в меню">
              <Input
                type="number"
                className="w-24"
                value={form.sortOrder}
                onChange={(event) => onPatch({ sortOrder: event.target.value })}
              />
            </FormField>
            <div className="flex items-center gap-x-3">
              <Switch
                checked={form.isVisible}
                onCheckedChange={(checked) => onPatch({ isVisible: checked })}
              />
              <Label size="small">Видимый на витрине</Label>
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
            <Button onClick={submit} isLoading={mutation.isPending} disabled={mutation.isPending}>
              {item === null ? "Создать" : "Сохранить"}
            </Button>
          </div>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

const ArrowIcon = ({ direction }: { direction: "up" | "down" }) => (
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
    {direction === "up" ? (
      <>
        <path d="M10 16V4" />
        <path d="m5.5 8.5 4.5-4.5 4.5 4.5" />
      </>
    ) : (
      <>
        <path d="M10 4v12" />
        <path d="m5.5 11.5 4.5 4.5 4.5-4.5" />
      </>
    )}
  </svg>
)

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

export default NavigationPage
