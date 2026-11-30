import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { Button, Container, Text, toast } from "@medusajs/ui"

import { contentApi } from "../../../../lib/content-api"
import {
  EMPTY_SEO_FORM,
  materialBaseBody,
} from "../../../../lib/content-form-utils"
import type { MaterialFormState } from "../../../../lib/content-form-utils"
import { PageFormFields } from "../../../../components/content/material-forms"
import {
  UnsavedBadge,
  useUnsavedChangesGuard,
} from "../../../../components/content/list-states"

/**
 * UI Route: создание информационной страницы (маршрут 66).
 * Сохранение создает ЧЕРНОВИК (без автопубликации); публикация — отдельное
 * действие на странице редактирования.
 */

const emptyForm: MaterialFormState = {
  title: "",
  slug: "",
  body: "",
  publishedAt: "",
  seo: EMPTY_SEO_FORM,
}

const CreateContentPagePage = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [form, setForm] = useState<MaterialFormState>(emptyForm)
  const [validation, setValidation] = useState<string | null>(null)

  useUnsavedChangesGuard(form.title !== "" || form.body !== "" || form.slug !== "")

  const createMutation = useMutation({
    mutationFn: () =>
      contentApi.pages.create({
        ...materialBaseBody(form, false),
        status: "draft",
      }),
    onSuccess: (result) => {
      toast.success("Черновик страницы создан")
      void queryClient.invalidateQueries({ queryKey: ["content"] })
      navigate(`/content/pages/${result.content_page.id}`)
    },
    onError: (error: Error) => {
      toast.error("Не удалось создать страницу", { description: error.message })
    },
  })

  const onPatch = (patch: Partial<MaterialFormState>): void => {
    setForm((current) => ({ ...current, ...patch }))
  }

  const submit = (): void => {
    if (!form.title.trim()) {
      setValidation("Укажите название страницы")
      return
    }
    if (!form.slug.trim()) {
      setValidation("Укажите slug — адрес страницы на витрине")
      return
    }
    if (!form.body.trim()) {
      setValidation("Напишите текст страницы")
      return
    }
    setValidation(null)
    createMutation.mutate()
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
            Новая страница
          </Text>
          <Text className="text-ui-fg-subtle" size="small">
            Сохранение создает черновик — он появится на витрине только после
            публикации
          </Text>
        </div>
      </div>

      <div className="border-t border-ui-border-base px-6 py-6">
        <PageFormFields
          form={form}
          onPatch={onPatch}
          suggestSlugFrom={form.title}
          isPublished={false}
        />
        {validation && (
          <Text className="text-ui-tag-red-text" size="small" data-testid="form-validation">
            {validation}
          </Text>
        )}
      </div>

      <div className="flex items-center justify-end gap-x-3 border-t border-ui-border-base px-6 py-4">
        {createMutation.isPending ? <UnsavedBadge /> : null}
        <Button variant="secondary" onClick={() => navigate("/content/pages")}>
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

export default CreateContentPagePage
