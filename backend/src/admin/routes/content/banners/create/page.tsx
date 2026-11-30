import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { Button, Container, Text, toast } from "@medusajs/ui"

import { contentApi } from "../../../../lib/content-api"
import { bannerCreateBody } from "../../../../lib/content-form-utils"
import type { BannerFormState } from "../../../../lib/content-form-utils"
import { BannerFormFields } from "../../../../components/content/banner-form"
import {
  UnsavedBadge,
  useUnsavedChangesGuard,
} from "../../../../components/content/list-states"

/**
 * UI Route: создание баннера (маршрут 81). Изображение обязательно —
 * проверка на клиенте только для UX, сервер валидирует повторно.
 */

const emptyForm: BannerFormState = {
  title: "",
  slug: "",
  image: null,
  mobileImage: null,
  text: "",
  linkUrl: "",
  linkLabel: "",
  placement: "home-top",
  sortOrder: "0",
  startsAt: "",
  endsAt: "",
  isActive: true,
}

const CreateBannerPage = () => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [form, setForm] = useState<BannerFormState>(emptyForm)
  const [validation, setValidation] = useState<string | null>(null)

  useUnsavedChangesGuard(
    form.title !== "" || form.slug !== "" || form.image !== null || form.text !== ""
  )

  const createMutation = useMutation({
    mutationFn: () => contentApi.banners.create(bannerCreateBody(form)),
    onSuccess: () => {
      toast.success("Баннер создан")
      void queryClient.invalidateQueries({ queryKey: ["content"] })
      navigate("/content/banners")
    },
    onError: (error: Error) => {
      toast.error("Не удалось создать баннер", { description: error.message })
    },
  })

  const onPatch = (patch: Partial<BannerFormState>): void => {
    setForm((current) => ({ ...current, ...patch }))
  }

  const submit = (): void => {
    if (!form.slug.trim()) {
      setValidation("Укажите slug баннера")
      return
    }
    if (form.image === null) {
      setValidation("Загрузите основное изображение баннера")
      return
    }
    if (!form.image.alt.trim()) {
      setValidation("Заполните alt-текст изображения")
      return
    }
    setValidation(null)
    createMutation.mutate()
  }

  return (
    <Container className="p-0">
      <div className="px-6 py-4">
        <Link
          to="/content/banners"
          className="text-ui-fg-subtle txt-compact-small hover:text-ui-fg-base"
        >
          ← Баннеры
        </Link>
        <Text size="xlarge" weight="plus">
          Новый баннер
        </Text>
      </div>

      <div className="border-t border-ui-border-base px-6 py-6">
        <BannerFormFields form={form} onPatch={onPatch} suggestSlugFrom={form.title} />
        {validation && (
          <Text className="text-ui-tag-red-text" size="small" data-testid="form-validation">
            {validation}
          </Text>
        )}
      </div>

      <div className="flex items-center justify-end gap-x-3 border-t border-ui-border-base px-6 py-4">
        {createMutation.isPending ? <UnsavedBadge /> : null}
        <Button variant="secondary" onClick={() => navigate("/content/banners")}>
          Отмена
        </Button>
        <Button
          onClick={submit}
          isLoading={createMutation.isPending}
          disabled={createMutation.isPending}
          data-testid="material-save"
        >
          Создать баннер
        </Button>
      </div>
    </Container>
  )
}

export default CreateBannerPage
