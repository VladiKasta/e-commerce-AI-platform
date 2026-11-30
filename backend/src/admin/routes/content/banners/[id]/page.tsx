import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { Button, Container, IconButton, Text, toast, usePrompt } from "@medusajs/ui"

import { contentApi, resolveMediaValue } from "../../../../lib/content-api"
import {
  bannerUpdateBody,
  formatDateTime,
  localInputToUtc,
  utcToLocalInput,
} from "../../../../lib/content-form-utils"
import type { BannerFormState } from "../../../../lib/content-form-utils"
import { BannerFormFields } from "../../../../components/content/banner-form"
import {
  ListError,
  ListLoading,
  UnsavedBadge,
  useUnsavedChangesGuard,
} from "../../../../components/content/list-states"

/**
 * UI Route: редактирование баннера (маршруты 81–82). Основное изображение
 * обязательно (очистить в форме нельзя — сохранить не даст клиентская
 * проверка); расписание и мобильное изображение очищаются null-ом (7.7).
 */

const EditBannerPage = () => {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const prompt = usePrompt()
  const queryClient = useQueryClient()

  const [form, setForm] = useState<BannerFormState | null>(null)
  const [initialJson, setInitialJson] = useState("")

  const bannerQuery = useQuery({
    queryKey: ["content", "banner", id],
    queryFn: () => contentApi.banners.retrieve(id),
    enabled: id !== "",
  })

  useEffect(() => {
    const banner = bannerQuery.data?.banner
    if (!banner) {
      return
    }
    let cancelled = false
    void (async () => {
      const [image, mobileImage] = await Promise.all([
        resolveMediaValue(banner.image_file_id, banner.image_alt),
        resolveMediaValue(banner.mobile_image_file_id, banner.mobile_image_alt),
      ])
      if (cancelled) {
        return
      }
      const next: BannerFormState = {
        title: banner.title ?? "",
        slug: banner.slug,
        image,
        mobileImage,
        text: banner.text ?? "",
        linkUrl: banner.link_url ?? "",
        linkLabel: banner.link_label ?? "",
        placement: banner.placement,
        sortOrder: String(banner.sort_order),
        startsAt: utcToLocalInput(banner.starts_at),
        endsAt: utcToLocalInput(banner.ends_at),
        isActive: banner.is_active,
      }
      setForm(next)
      setInitialJson(JSON.stringify(next))
    })()
    return () => {
      cancelled = true
    }
  }, [bannerQuery.data])

  const isDirty = form !== null && JSON.stringify(form) !== initialJson
  useUnsavedChangesGuard(isDirty)

  const saveMutation = useMutation({
    mutationFn: () => {
      if (form === null) {
        throw new Error("Форма не загружена")
      }
      return contentApi.banners.update(id, bannerUpdateBody(form))
    },
    onSuccess: () => {
      toast.success("Баннер сохранен")
      if (form !== null) {
        setInitialJson(JSON.stringify(form))
      }
      void queryClient.invalidateQueries({ queryKey: ["content"] })
    },
    onError: (error: Error) => {
      toast.error("Не удалось сохранить баннер", { description: error.message })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => contentApi.banners.remove(id),
    onSuccess: () => {
      toast.success("Баннер удален")
      void queryClient.invalidateQueries({ queryKey: ["content"] })
      navigate("/content/banners")
    },
    onError: (error: Error) => {
      toast.error("Не удалось удалить баннер", { description: error.message })
    },
  })

  const banner = bannerQuery.data?.banner

  const onPatch = (patch: Partial<BannerFormState>): void => {
    setForm((current) => (current === null ? current : { ...current, ...patch }))
  }

  const submit = (): void => {
    if (form === null) {
      return
    }
    if (form.image === null) {
      toast.error("Основное изображение обязательно — загрузите или верните прежнее")
      return
    }
    if (!form.image.alt.trim()) {
      toast.error("Заполните alt-текст изображения")
      return
    }
    const startsAt = localInputToUtc(form.startsAt)
    const endsAt = localInputToUtc(form.endsAt)
    if (startsAt && endsAt && startsAt > endsAt) {
      toast.error("Начало показа позже окончания — баннер никогда не показался бы")
      return
    }
    saveMutation.mutate()
  }

  const handleDelete = async (): Promise<void> => {
    const confirmed = await prompt({
      title: "Удалить баннер?",
      description: `«${banner?.title ?? banner?.slug ?? ""}» будет удален безвозвратно.`,
      confirmText: "Удалить",
      cancelText: "Отмена",
      variant: "danger",
    })
    if (confirmed) {
      deleteMutation.mutate()
    }
  }

  if (bannerQuery.isLoading) {
    return (
      <Container className="p-6">
        <ListLoading rows={8} />
      </Container>
    )
  }

  if (bannerQuery.isError || !banner) {
    return (
      <Container className="p-6">
        <ListError
          message={(bannerQuery.error as Error | undefined)?.message ?? "баннер не найден"}
          onRetry={() => void bannerQuery.refetch()}
        />
      </Container>
    )
  }

  return (
    <Container className="p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Link
            to="/content/banners"
            className="text-ui-fg-subtle txt-compact-small hover:text-ui-fg-base"
          >
            ← Баннеры
          </Link>
          <Text size="xlarge" weight="plus">
            {banner.title ?? banner.slug}
          </Text>
          <Text className="text-ui-fg-subtle" size="small">
            изменено {formatDateTime(banner.updated_at)}
          </Text>
        </div>
        <IconButton
          variant="transparent"
          size="small"
          className="text-ui-tag-red-text"
          aria-label="Удалить баннер"
          onClick={() => void handleDelete()}
          disabled={deleteMutation.isPending}
        >
          <TrashIcon />
        </IconButton>
      </div>

      {form === null ? (
        <div className="border-t border-ui-border-base px-6 py-6">
          <ListLoading rows={6} />
        </div>
      ) : (
        <>
          <div className="border-t border-ui-border-base px-6 py-6">
            <BannerFormFields form={form} onPatch={onPatch} />
          </div>
          <div className="flex items-center justify-end gap-x-3 border-t border-ui-border-base px-6 py-4">
            {isDirty ? <UnsavedBadge /> : null}
            <Button variant="secondary" onClick={() => navigate("/content/banners")}>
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

export default EditBannerPage
