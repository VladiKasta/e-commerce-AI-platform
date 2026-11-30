import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { Button, Container, Heading, IconButton, Input, Label, Text, Textarea, toast } from "@medusajs/ui"

import { contentApi, resolveMediaValue } from "../../../lib/content-api"
import {
  EMPTY_HERO,
  blocksBody,
  heroBody,
  moveArrayItem,
} from "../../../lib/content-form-utils"
import type {
  HomeBlockFormState,
  HomeHeroFormState,
} from "../../../lib/content-form-utils"
import { MediaField } from "../../../components/media/media-field"
import { RichTextEditor } from "../../../components/rich-text/rich-text-editor"
import type { RichTextEditorHandle } from "../../../components/rich-text/rich-text-editor"
import { RichTextImageUploadButton } from "../../../components/media/rich-text-image-upload-button"
import { FormField } from "../../../components/content/material-forms"
import {
  ListError,
  ListLoading,
  SectionHeading,
  UnsavedBadge,
  useUnsavedChangesGuard,
} from "../../../components/content/list-states"

/**
 * UI Route: контент главной страницы (маршруты 83–84, singleton upsert).
 * Hero + блоки text/image/link (закрытый набор, без визуального
 * конструктора): добавление, редактирование, удаление, порядок — кнопками
 * вверх/вниз. Ссылки на категории/коллекции — URL/хэндлы без дублирования
 * коммерческих сущностей.
 */

let blockUid = 0
const nextBlockUid = (): string => {
  blockUid += 1
  return `block-${blockUid}`
}

const emptyBlock = (type: HomeBlockFormState["type"]): HomeBlockFormState => ({
  uid: nextBlockUid(),
  type,
  heading: "",
  text: "",
  image: null,
  url: "",
  caption: "",
  label: "",
  note: "",
})

interface HomeFormState {
  hero: HomeHeroFormState
  blocks: HomeBlockFormState[]
}

const HomePageContentPage = () => {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<HomeFormState | null>(null)
  const [initialJson, setInitialJson] = useState("")

  const homeQuery = useQuery({
    queryKey: ["content", "home"],
    queryFn: () => contentApi.home.retrieve(),
  })

  useEffect(() => {
    const home = homeQuery.data?.home
    if (home === undefined) {
      return
    }
    let cancelled = false
    void (async () => {
      const heroImage = await resolveMediaValue(home?.hero?.imageFileId, home?.hero?.imageAlt)
      const blocks: HomeBlockFormState[] = []
      for (const block of home?.blocks ?? []) {
        if (block.type === "text") {
          blocks.push({
            ...emptyBlock("text"),
            heading: block.heading ?? "",
            text: block.text,
          })
        } else if (block.type === "image") {
          const media = await resolveMediaValue(block.imageFileId, block.imageAlt)
          blocks.push({
            ...emptyBlock("image"),
            image: media,
            url: block.url ?? "",
            caption: block.caption ?? "",
          })
        } else {
          blocks.push({
            ...emptyBlock("link"),
            label: block.label,
            url: block.url,
            note: block.note ?? "",
          })
        }
      }
      if (cancelled) {
        return
      }
      const hero: HomeHeroFormState = {
        title: home?.hero?.title ?? "",
        subtitle: home?.hero?.subtitle ?? "",
        image: heroImage,
        ctaUrl: home?.hero?.ctaUrl ?? "",
        ctaLabel: home?.hero?.ctaLabel ?? "",
      }
      const next = { hero, blocks }
      setForm(next)
      setInitialJson(JSON.stringify(next))
    })()
    return () => {
      cancelled = true
    }
  }, [homeQuery.data])

  const isDirty = form !== null && JSON.stringify(form) !== initialJson
  useUnsavedChangesGuard(isDirty)

  const saveMutation = useMutation({
    mutationFn: () => {
      if (form === null) {
        throw new Error("Форма не загружена")
      }
      return contentApi.home.save({
        hero: heroBody(form.hero),
        blocks: blocksBody(form.blocks),
      })
    },
    onSuccess: () => {
      toast.success("Главная страница сохранена")
      if (form !== null) {
        setInitialJson(JSON.stringify(form))
      }
      void queryClient.invalidateQueries({ queryKey: ["content"] })
    },
    onError: (error: Error) => {
      toast.error("Не удалось сохранить главную страницу", { description: error.message })
    },
  })

  const onHeroPatch = (patch: Partial<HomeHeroFormState>): void => {
    setForm((current) =>
      current === null ? current : { ...current, hero: { ...current.hero, ...patch } }
    )
  }

  const onBlockPatch = (uid: string, patch: Partial<HomeBlockFormState>): void => {
    setForm((current) =>
      current === null
        ? current
        : {
            ...current,
            blocks: current.blocks.map((block) =>
              block.uid === uid ? { ...block, ...patch } : block
            ),
          }
    )
  }

  const addBlock = (type: HomeBlockFormState["type"]): void => {
    setForm((current) =>
      current === null ? current : { ...current, blocks: [...current.blocks, emptyBlock(type)] }
    )
  }

  const removeBlock = (uid: string): void => {
    setForm((current) =>
      current === null
        ? current
        : { ...current, blocks: current.blocks.filter((block) => block.uid !== uid) }
    )
  }

  const moveBlock = (uid: string, direction: "up" | "down"): void => {
    setForm((current) => {
      if (current === null) {
        return current
      }
      const index = current.blocks.findIndex((block) => block.uid === uid)
      return {
        ...current,
        blocks: moveArrayItem(current.blocks, index, direction),
      }
    })
  }

  const submit = (): void => {
    if (form === null) {
      return
    }
    const invalidBlock = form.blocks.find(
      (block) =>
        (block.type === "text" && !block.text.trim()) ||
        (block.type === "image" && (block.image === null || !block.image.alt.trim())) ||
        (block.type === "link" && (!block.label.trim() || !block.url.trim()))
    )
    if (invalidBlock !== undefined) {
      toast.error(
        "Заполните все блоки: текст, изображение с alt или ссылку с названием и URL"
      )
      return
    }
    saveMutation.mutate()
  }

  if (homeQuery.isLoading) {
    return (
      <Container className="p-6">
        <ListLoading rows={8} />
      </Container>
    )
  }

  if (homeQuery.isError) {
    return (
      <Container className="p-6">
        <ListError
          message={(homeQuery.error as Error).message}
          onRetry={() => void homeQuery.refetch()}
        />
      </Container>
    )
  }

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <SectionHeading
          title="Главная страница"
          description="Hero-блок и упорядоченные блоки контента"
        />
      </div>

      {form === null ? (
        <div className="px-6 py-6">
          <ListLoading rows={6} />
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-y-6 px-6 py-6">
            <Heading level="h3">Hero</Heading>
            <FormField label="Заголовок">
              <Input
                value={form.hero.title}
                onChange={(event) => onHeroPatch({ title: event.target.value })}
                data-testid="hero-title"
              />
            </FormField>
            <FormField label="Подзаголовок">
              <Textarea
                value={form.hero.subtitle}
                onChange={(event) => onHeroPatch({ subtitle: event.target.value })}
                data-testid="hero-subtitle"
              />
            </FormField>
            <MediaField
              label="Изображение hero"
              hint="Крупный баннер первой экранной зоны"
              value={form.hero.image}
              onChange={(image) => onHeroPatch({ image })}
            />
            <div className="flex flex-col gap-y-6 md:flex-row md:gap-x-6">
              <div className="flex-1">
                <FormField
                  label="Ссылка кнопки"
                  hint="Куда ведет кнопка: /catalog, /collections/<handle> или https://…"
                >
                  <Input
                    value={form.hero.ctaUrl}
                    onChange={(event) => onHeroPatch({ ctaUrl: event.target.value })}
                    data-testid="hero-cta-url"
                  />
                </FormField>
              </div>
              <div className="flex-1">
                <FormField label="Подпись кнопки">
                  <Input
                    value={form.hero.ctaLabel}
                    onChange={(event) => onHeroPatch({ ctaLabel: event.target.value })}
                    data-testid="hero-cta-label"
                  />
                </FormField>
              </div>
            </div>

            <div className="flex flex-col gap-y-4">
              <div className="flex items-center justify-between">
                <Heading level="h3">Блоки контента</Heading>
                <div className="flex items-center gap-x-2">
                  <Button variant="secondary" size="small" onClick={() => addBlock("text")}>
                    + Текст
                  </Button>
                  <Button variant="secondary" size="small" onClick={() => addBlock("image")}>
                    + Изображение
                  </Button>
                  <Button variant="secondary" size="small" onClick={() => addBlock("link")}>
                    + Ссылка
                  </Button>
                </div>
              </div>
              <Text className="text-ui-fg-subtle" size="xsmall">
                Типы блоков фиксированы (текст, изображение, ссылка); порядок —
                кнопками вверх/вниз. Ссылки на каталог: /catalog, на коллекцию —
                /collections/&lt;handle&gt;, на категорию — /categories/&lt;handle&gt;.
              </Text>
              {form.blocks.length === 0 && (
                <Text className="text-ui-fg-subtle" size="small">
                  Блоков пока нет — добавьте первый.
                </Text>
              )}
              {form.blocks.map((block, index) => (
                <BlockCard
                  key={block.uid}
                  block={block}
                  index={index}
                  total={form.blocks.length}
                  onPatch={(patch) => onBlockPatch(block.uid, patch)}
                  onMove={(direction) => moveBlock(block.uid, direction)}
                  onRemove={() => removeBlock(block.uid)}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-x-3 px-6 py-4">
            {isDirty ? <UnsavedBadge /> : null}
            <Button
              onClick={submit}
              isLoading={saveMutation.isPending}
              disabled={saveMutation.isPending}
              data-testid="material-save"
            >
              Сохранить
            </Button>
          </div>
        </>
      )}
    </Container>
  )
}

// ── Карточка блока ──────────────────────────────────────────────────────────

const BLOCK_TYPE_LABELS: Record<HomeBlockFormState["type"], string> = {
  text: "Текстовый блок",
  image: "Изображение",
  link: "Ссылка",
}

const BlockCard = ({
  block,
  index,
  total,
  onPatch,
  onMove,
  onRemove,
}: {
  block: HomeBlockFormState
  index: number
  total: number
  onPatch: (patch: Partial<HomeBlockFormState>) => void
  onMove: (direction: "up" | "down") => void
  onRemove: () => void
}) => {
  const editorRef = useRef<RichTextEditorHandle | null>(null)
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])

  return (
    <div className="flex flex-col gap-y-4 rounded-lg border border-ui-border-base p-4" data-testid="home-block">
      <div className="flex items-center justify-between">
        <Label size="small" weight="plus">
          {index + 1}. {BLOCK_TYPE_LABELS[block.type]}
        </Label>
        <div className="flex items-center gap-x-1">
          <IconButton
            variant="transparent"
            size="small"
            aria-label="Переместить блок вверх"
            disabled={index === 0}
            onClick={() => onMove("up")}
          >
            <ArrowIcon direction="up" />
          </IconButton>
          <IconButton
            variant="transparent"
            size="small"
            aria-label="Переместить блок вниз"
            disabled={index === total - 1}
            onClick={() => onMove("down")}
          >
            <ArrowIcon direction="down" />
          </IconButton>
          <IconButton
            variant="transparent"
            size="small"
            className="text-ui-tag-red-text"
            aria-label="Удалить блок"
            onClick={onRemove}
          >
            <TrashIcon />
          </IconButton>
        </div>
      </div>

      {block.type === "text" && (
        <>
          <FormField label="Заголовок блока" hint="Необязательно">
            <Input
              value={block.heading}
              onChange={(event) => onPatch({ heading: event.target.value })}
            />
          </FormField>
          <div className="flex flex-col gap-y-2">
            <div className="flex items-center justify-between">
              <Label size="small" weight="plus">
                Текст (Markdown)
              </Label>
              <RichTextImageUploadButton
                editor={mounted ? editorRef.current : null}
              />
            </div>
            <RichTextEditor
              ref={editorRef}
              value={block.text}
              onChange={(text) => onPatch({ text })}
              placeholder="Текст блока…"
              data-testid="home-block-text"
            />
          </div>
        </>
      )}

      {block.type === "image" && (
        <>
          <MediaField
            label="Изображение блока"
            value={block.image}
            onChange={(image) => onPatch({ image })}
          />
          <FormField
            label="Ссылка"
            hint="Необязательно: куда ведет изображение"
          >
            <Input value={block.url} onChange={(event) => onPatch({ url: event.target.value })} />
          </FormField>
          <FormField label="Подпись" hint="Необязательно">
            <Input
              value={block.caption}
              onChange={(event) => onPatch({ caption: event.target.value })}
            />
          </FormField>
        </>
      )}

      {block.type === "link" && (
        <div className="flex flex-col gap-y-4 md:flex-row md:gap-x-4">
          <div className="flex-1">
            <FormField label="Название">
              <Input
                value={block.label}
                onChange={(event) => onPatch({ label: event.target.value })}
              />
            </FormField>
          </div>
          <div className="flex-1">
            <FormField label="URL">
              <Input
                value={block.url}
                onChange={(event) => onPatch({ url: event.target.value })}
                placeholder="/catalog"
              />
            </FormField>
          </div>
          <div className="flex-1">
            <FormField label="Примечание" hint="Необязательно">
              <Input
                value={block.note}
                onChange={(event) => onPatch({ note: event.target.value })}
              />
            </FormField>
          </div>
        </div>
      )}
    </div>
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

export default HomePageContentPage
