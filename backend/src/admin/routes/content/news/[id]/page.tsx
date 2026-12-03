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
  formatDateTime,
  materialBaseBody,
  newsExtrasUpdateBody,
  seoToForm,
  utcToLocalInput,
} from "../../../../lib/content-form-utils"
import type { NewsFormState } from "../../../../lib/content-form-utils"
import { NewsFormFields } from "../../../../components/content/material-forms"
import {
  ListError,
  ListLoading,
  PublicationBadge,
  UnsavedBadge,
  useUnsavedChangesGuard,
} from "../../../../components/content/list-states"

/**
 * UI Route: редактирование новости (маршруты 73–76). Обложка хранится парой
 * file_id+alt; очистка поля сохраняется как null-пара (контракт 7.7).
 * Правка опубликованной новости применяется сразу — форма предупреждает.
 */

const EditContentNewsPage = () => {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const prompt = usePrompt()
  const queryClient = useQueryClient()

  const [form, setForm] = useState<NewsFormState | null>(null)
  const [initialJson, setInitialJson] = useState("")

  const newsQuery = useQuery({
    queryKey: ["content", "news-item", id],
    queryFn: () => contentApi.news.retrieve(id),
    enabled: id !== "",
  })

  const categoriesQuery = useQuery({
    queryKey: ["content", "news-categories"],
    queryFn: () => contentApi.newsCategories.list(),
  })

  useEffect(() => {
    const item = newsQuery.data?.content_news
    if (!item) {
      return
    }
    let cancelled = false
    void (async () => {
      const [ogMedia, coverMedia] = await Promise.all([
        resolveMediaValue(item.seo?.ogFileId, item.seo?.ogFileAlt),
        resolveMediaValue(item.cover_file_id, item.cover_alt),
      ])
      if (cancelled) {
        return
      }
      const next: NewsFormState = {
        title: item.title,
        slug: item.slug,
        body: item.body,
        formSlugs: item.form_slugs ?? [],
        publishedAt: utcToLocalInput(item.published_at),
        seo: seoToForm(item.seo, ogMedia?.url ?? ""),
        excerpt: item.excerpt ?? "",
        categoryId: item.category_id ?? "",
        cover: coverMedia,
      }
      setForm(next)
      setInitialJson(JSON.stringify(next))
    })()
    return () => {
      cancelled = true
    }
  }, [newsQuery.data])

  const isDirty = form !== null && JSON.stringify(form) !== initialJson
  useUnsavedChangesGuard(isDirty)

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ["content"] })
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      if (form === null) {
        throw new Error("Форма не загружена")
      }
      return contentApi.news.update(id, {
        ...materialBaseBody(form, newsQuery.data?.content_news.status === "published"),
        ...newsExtrasUpdateBody(form),
      })
    },
    onSuccess: (result) => {
      toast.success("Новость сохранена")
      setForm((current) => {
        if (current === null) {
          return current
        }
        const next: NewsFormState = {
          ...current,
          slug: result.content_news.slug,
          title: result.content_news.title,
        }
        setInitialJson(JSON.stringify(next))
        return next
      })
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось сохранить новость", { description: error.message })
    },
  })

  const publishMutation = useMutation({
    mutationFn: () => contentApi.news.publish(id),
    onSuccess: () => {
      toast.success("Новость опубликована — изменения видны на сайте")
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось опубликовать новость", { description: error.message })
    },
  })

  const unpublishMutation = useMutation({
    mutationFn: () => contentApi.news.unpublish(id),
    onSuccess: () => {
      toast.success("Новость снята с публикации")
      invalidate()
    },
    onError: (error: Error) => {
      toast.error("Не удалось снять новость с публикации", { description: error.message })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => contentApi.news.remove(id),
    onSuccess: () => {
      toast.success("Новость удалена")
      invalidate()
      navigate("/content/news")
    },
    onError: (error: Error) => {
      toast.error("Не удалось удалить новость", { description: error.message })
    },
  })

  const item = newsQuery.data?.content_news

  const onPatch = (patch: Partial<NewsFormState>): void => {
    setForm((current) => (current === null ? current : { ...current, ...patch }))
  }

  const submit = (): void => {
    if (form === null) {
      return
    }
    if (!form.title.trim() || !form.slug.trim() || !form.body.trim()) {
      toast.error("Заголовок, slug и текст новости обязательны")
      return
    }
    if (form.cover !== null && !form.cover.alt.trim()) {
      toast.error("Заполните alt-текст обложки (или удалите обложку)")
      return
    }
    saveMutation.mutate()
  }

  const handleUnpublish = async (): Promise<void> => {
    const confirmed = await prompt({
      title: "Снять новость с публикации?",
      description: "Новость пропадет с витрины сразу. Черновик сохранится, дата первой публикации не сбросится.",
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
      title: "Удалить новость?",
      description: `«${item?.title ?? ""}» будет удалена безвозвратно вместе с черновиком.`,
      confirmText: "Удалить",
      cancelText: "Отмена",
      variant: "danger",
    })
    if (confirmed) {
      deleteMutation.mutate()
    }
  }

  if (newsQuery.isLoading) {
    return (
      <Container className="p-6">
        <ListLoading rows={8} />
      </Container>
    )
  }

  if (newsQuery.isError || !item) {
    return (
      <Container className="p-6">
        <ListError
          message={(newsQuery.error as Error | undefined)?.message ?? "новость не найдена"}
          onRetry={() => void newsQuery.refetch()}
        />
      </Container>
    )
  }

  return (
    <Container className="p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Link
            to="/content/news"
            className="text-ui-fg-subtle txt-compact-small hover:text-ui-fg-base"
          >
            ← Новости
          </Link>
          <Text size="xlarge" weight="plus">
            {item.title}
          </Text>
          <Text className="text-ui-fg-subtle" size="small">
            /news/{item.slug} · изменено {formatDateTime(item.updated_at)}
          </Text>
        </div>
        <div className="flex items-center gap-x-2">
          <PublicationBadge status={item.status} />
          <OpenOnSite type="news" slug={item.slug} published={item.status === "published"} />
          {item.status === "published" ? (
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
            aria-label="Удалить новость"
            onClick={() => void handleDelete()}
            disabled={deleteMutation.isPending}
          >
            <TrashIcon />
          </IconButton>
        </div>
      </div>

      {item.status === "published" && (
        <div className="px-6 pb-4">
          <Alert variant="warning" data-testid="published-warning">
            Новость опубликована: сохраненные изменения сразу появляются на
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
            <NewsFormFields
              form={form}
              onPatch={onPatch}
              isPublished={item.status === "published"}
              categories={categoriesQuery.data?.news_categories ?? []}
            />
          </div>
          <div className="flex items-center justify-end gap-x-3 border-t border-ui-border-base px-6 py-4">
            {isDirty ? <UnsavedBadge /> : null}
            <Button variant="secondary" onClick={() => navigate("/content/news")}>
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

export default EditContentNewsPage
