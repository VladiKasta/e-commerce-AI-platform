import { OpenOnSite } from "../../../../components/content/open-on-site"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import {
  Alert,
  Button,
  Container,
  IconButton,
  Text,
  toast,
  usePrompt,
} from "@medusajs/ui"

import { contentApi, resolveMediaValue } from "../../../../lib/content-api"
import {
  EMPTY_SEO_FORM,
  formatDateTime,
  pageBody,
  seoToForm,
  utcToLocalInput,
} from "../../../../lib/content-form-utils"
import type { PageFormState } from "../../../../lib/content-form-utils"
import { PageFormFields } from "../../../../components/content/material-forms"
import {
  ListError,
  ListLoading,
  PublicationBadge,
  UnsavedBadge,
  useUnsavedChangesGuard,
} from "../../../../components/content/list-states"

/**
 * UI Route: редактирование информационной страницы (маршруты 67–70).
 * Правка опубликованной страницы применяется сразу — форма предупреждает.
 * published_at у опубликованного материала неизменен (семантика сервера).
 * Смена шаблона (7.9) не изменяет остальные поля; шаблон, удаленный из
 * реестра, показывается предупреждением (PageTemplateSelect).
 */

const rowToForm = (
  page: {
    title: string
    slug: string
    body: string
    form_slugs?: string[] | null
    template: string
    published_at: string | null
    seo: Parameters<typeof seoToForm>[0]
  },
  ogUrl: string
): PageFormState => ({
  title: page.title,
  slug: page.slug,
  body: page.body,
  formSlugs: page.form_slugs ?? [],
  template: page.template,
  publishedAt: utcToLocalInput(page.published_at),
  seo: seoToForm(page.seo, ogUrl),
})

const EditContentPagePage = () => {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const prompt = usePrompt()
  const queryClient = useQueryClient()

  const [form, setForm] = useState<PageFormState | null>(null)
  const [initialJson, setInitialJson] = useState("")

  const pageQuery = useQuery({
    queryKey: ["content", "page", id],
    queryFn: () => contentApi.pages.retrieve(id),
    enabled: id !== "",
  })

  // Загрузка записи в форму: OG-изображение резолвится в URL для preview.
  useEffect(() => {
    const page = pageQuery.data?.content_page
    if (!page) {
      return
    }
    let cancelled = false
    void (async () => {
      const ogMedia = await resolveMediaValue(page.seo?.ogFileId, page.seo?.ogFileAlt)
      if (cancelled) {
        return
      }
      const next = rowToForm(page, ogMedia?.url ?? "")
      setForm(next)
      setInitialJson(JSON.stringify(next))
    })()
    return () => {
      cancelled = true
    }
  }, [pageQuery.data])

  useUnsavedChangesGuard(form !== null && JSON.stringify(form) !== initialJson)

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["content"] })
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      if (form === null) {
        throw new Error("Форма не загружена")
      }
      // originalTemplate: template отправляется только при фактической
      // смене — неизменный (в т.ч. удаленный из реестра) не отправляется,
      // правка остальных полей страницы остается возможной (7.9 §8).
      return contentApi.pages.update(id, pageBody(form, isPublished(), page?.template))
    },
    onSuccess: (result) => {
      toast.success("Страница сохранена")
      setForm((current) => {
        const next = rowToForm(result.content_page, current?.seo.og?.url ?? "")
        setInitialJson(JSON.stringify(next))
        return next
      })
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось сохранить страницу", { description: error.message })
    },
  })

  const publishMutation = useMutation({
    mutationFn: () => contentApi.pages.publish(id),
    onSuccess: () => {
      toast.success("Страница опубликована — изменения видны на сайте")
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось опубликовать страницу", { description: error.message })
    },
  })

  const unpublishMutation = useMutation({
    mutationFn: () => contentApi.pages.unpublish(id),
    onSuccess: () => {
      toast.success("Страница снята с публикации")
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось снять страницу с публикации", { description: error.message })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => contentApi.pages.remove(id),
    onSuccess: () => {
      toast.success("Страница удалена")
      invalidate()
      navigate("/content/pages")
    },
    onError: (error: Error) => {
      toast.error("Не удалось удалить страницу", { description: error.message })
    },
  })

  const page = pageQuery.data?.content_page
  const isPublished = (): boolean => page?.status === "published"
  const isDirty = form !== null && JSON.stringify(form) !== initialJson

  const onPatch = (patch: Partial<PageFormState>): void => {
    setForm((current) => (current === null ? current : { ...current, ...patch }))
  }

  const submit = (): void => {
    if (form === null) {
      return
    }
    if (!form.title.trim() || !form.slug.trim() || !form.body.trim()) {
      toast.error("Название, slug и текст страницы обязательны")
      return
    }
    saveMutation.mutate()
  }

  const handleUnpublish = async (): Promise<void> => {
    const confirmed = await prompt({
      title: "Снять страницу с публикации?",
      description: "Страница пропадет с витрины сразу. Черновик сохранится, дата первой публикации не сбросится.",
      confirmText: "Снять с публикации",
      cancelText: "Отмена",
      variant: "danger",
    })
    if (confirmed) {
      unpublishMutation.mutate()
    }
  }

  const handleDelete = async (): Promise<void> => {
    const confirmed = await prompt({
      title: "Удалить страницу?",
      description: `«${page?.title ?? ""}» будет удалена безвозвратно вместе с черновиком.`,
      confirmText: "Удалить",
      cancelText: "Отмена",
      variant: "danger",
    })
    if (confirmed) {
      deleteMutation.mutate()
    }
  }

  if (pageQuery.isLoading) {
    return (
      <Container className="p-6">
        <ListLoading rows={8} />
      </Container>
    )
  }

  if (pageQuery.isError || !page) {
    return (
      <Container className="p-6">
        <ListError
          message={(pageQuery.error as Error | undefined)?.message ?? "страница не найдена"}
          onRetry={() => void pageQuery.refetch()}
        />
      </Container>
    )
  }

  return (
    <Container className="p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Link
            to="/content/pages"
            className="text-ui-fg-subtle txt-compact-small hover:text-ui-fg-base"
          >
            ← Страницы
          </Link>
          <Text size="xlarge" weight="plus">
            {page.title}
          </Text>
          <Text className="text-ui-fg-subtle" size="small">
            /{page.slug} · изменено {formatDateTime(page.updated_at)}
          </Text>
        </div>
        <div className="flex items-center gap-x-2">
          <PublicationBadge status={page.status} />
          <OpenOnSite type="page" slug={page.slug} published={page.status === "published"} />
          {page.status === "published" ? (
            <Button
              variant="secondary"
              size="small"
              onClick={() => void handleUnpublish()}
              disabled={unpublishMutation.isPending}
            >
              Снять с публикации
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="small"
              onClick={() => publishMutation.mutate()}
              disabled={publishMutation.isPending}
            >
              Опубликовать
            </Button>
          )}
          <IconButton
            variant="transparent"
            size="small"
            className="text-ui-tag-red-text"
            aria-label="Удалить страницу"
            onClick={() => void handleDelete()}
            disabled={deleteMutation.isPending}
          >
            <TrashIcon />
          </IconButton>
        </div>
      </div>

      {page.status === "published" && (
        <div className="px-6 pb-4">
          <Alert variant="warning" dismissible={false} data-testid="published-warning">
            Страница опубликована: сохраненные изменения сразу появляются на
            витрине. Сначала снимите с публикации, чтобы редактировать «в черновике».
          </Alert>
        </div>
      )}

      {form === null ? (
        <div className="border-t border-ui-border-base px-6 py-6">
          <ListLoading rows={6} />
        </div>
      ) : (
        <>
          <div className="border-t border-ui-border-base px-6 py-6">
            <PageFormFields
              form={form}
              onPatch={onPatch}
              isPublished={page.status === "published"}
            />
          </div>
          <div className="flex items-center justify-end gap-x-3 border-t border-ui-border-base px-6 py-4">
            {isDirty ? <UnsavedBadge /> : null}
            <Button variant="secondary" onClick={() => navigate("/content/pages")}>
              К списку
            </Button>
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

export default EditContentPagePage
