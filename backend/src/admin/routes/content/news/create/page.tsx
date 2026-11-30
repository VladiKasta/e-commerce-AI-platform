import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { Button, Container, Text, toast } from "@medusajs/ui"

import { contentApi } from "../../../../lib/content-api"
import {
  EMPTY_SEO_FORM,
  materialBaseBody,
  newsExtrasCreateBody,
} from "../../../../lib/content-form-utils"
import type { NewsFormState } from "../../../../lib/content-form-utils"
import { NewsFormFields } from "../../../../components/content/material-forms"
import {
  UnsavedBadge,
  useUnsavedChangesGuard,
} from "../../../../components/content/list-states"

/**
 * UI Route: создание новости (маршрут 72). Сохранение создает черновик —
 * без автопубликации; обложка и рубрика необязательны.
 */

const emptyForm: NewsFormState = {
  title: "",
  slug: "",
  body: "",
  publishedAt: "",
  seo: EMPTY_SEO_FORM,
  excerpt: "",
  categoryId: "",
  cover: null,
}

const CreateContentNewsPage = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [form, setForm] = useState<NewsFormState>(emptyForm)
  const [validation, setValidation] = useState<string | null>(null)

  useUnsavedChangesGuard(form.title !== "" || form.body !== "" || form.slug !== "")

  const categoriesQuery = useQuery({
    queryKey: ["content", "news-categories"],
    queryFn: () => contentApi.newsCategories.list(),
  })

  const createMutation = useMutation({
    mutationFn: () =>
      contentApi.news.create({
        ...materialBaseBody(form, false),
        ...newsExtrasCreateBody(form),
        status: "draft",
      }),
    onSuccess: (result) => {
      toast.success("Черновик новости создан")
      void queryClient.invalidateQueries({ queryKey: ["content"] })
      navigate(`/content/news/${result.content_news.id}`)
    },
    onError: (error: Error) => {
      toast.error("Не удалось создать новость", { description: error.message })
    },
  })

  const onPatch = (patch: Partial<NewsFormState>): void => {
    setForm((current) => ({ ...current, ...patch }))
  }

  const submit = (): void => {
    if (!form.title.trim()) {
      setValidation("Укажите заголовок новости")
      return
    }
    if (!form.slug.trim()) {
      setValidation("Укажите slug — адрес новости на витрине")
      return
    }
    if (!form.body.trim()) {
      setValidation("Напишите текст новости")
      return
    }
    if (form.cover !== null && !form.cover.alt.trim()) {
      setValidation("Заполните alt-текст обложки (или удалите обложку)")
      return
    }
    setValidation(null)
    createMutation.mutate()
  }

  return (
    <Container className="p-0">
      <div className="px-6 py-4">
        <Link
          to="/content/news"
          className="text-ui-fg-subtle txt-compact-small hover:text-ui-fg-base"
        >
          ← Новости
        </Link>
        <Text size="xlarge" weight="plus">
          Новая новость
        </Text>
        <Text className="text-ui-fg-subtle" size="small">
          Сохранение создает черновик — публикация отдельным действием
        </Text>
      </div>

      <div className="border-t border-ui-border-base px-6 py-6">
        <NewsFormFields
          form={form}
          onPatch={onPatch}
          suggestSlugFrom={form.title}
          isPublished={false}
          categories={categoriesQuery.data?.news_categories ?? []}
        />
        {validation && (
          <Text className="text-ui-tag-red-text" size="small" data-testid="form-validation">
            {validation}
          </Text>
        )}
      </div>

      <div className="flex items-center justify-end gap-x-3 border-t border-ui-border-base px-6 py-4">
        {createMutation.isPending ? <UnsavedBadge /> : null}
        <Button variant="secondary" onClick={() => navigate("/content/news")}>
          Отмена
        </Button>
        <Button
          onClick={submit}
          isLoading={createMutation.isPending}
          disabled={createMutation.isPending}
          data-testid="material-save"
        >
          Создать черновик
        </Button>
      </div>
    </Container>
  )
}

export default CreateContentNewsPage
