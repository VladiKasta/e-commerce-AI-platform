import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { Button, Container, Heading, IconButton, Input, Text, Textarea, toast } from "@medusajs/ui"

import { contentApi, resolveMediaValue } from "../../../lib/content-api"
import type { SiteSettingsRow } from "../../../lib/content-api"
import { EMPTY_SITE_SETTINGS, siteSettingsBody } from "../../../lib/content-form-utils"
import type { SiteSettingsFormState } from "../../../lib/content-form-utils"
import { MediaField } from "../../../components/media/media-field"
import { FormField } from "../../../components/content/material-forms"
import {
  ListError,
  ListLoading,
  UnsavedBadge,
  useUnsavedChangesGuard,
} from "../../../components/content/list-states"

/**
 * UI Route: настройки сайта (маршруты 89–90, singleton upsert).
 * Только презентационные поля (контракт siteSettingsSchema 7.5):
 * логотип, favicon, контакты, график, соцсети, реквизиты, глобальные SEO.
 * Отображаемое имя магазина — из штатного Store Module (не дублируется);
 * секреты и скрипты контрактом запрещены. Favicon — JPEG/PNG/WebP (ICO/SVG
 * серверной защитой загрузок не поддерживаются — docs/content-admin.md).
 */

const SiteSettingsPage = () => {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<SiteSettingsFormState | null>(null)
  const [initialJson, setInitialJson] = useState("")

  const settingsQuery = useQuery({
    queryKey: ["content", "site-settings"],
    queryFn: () => contentApi.siteSettings.retrieve(),
  })

  const storeQuery = useQuery({
    queryKey: ["content", "store"],
    queryFn: () => contentApi.store.retrieve(),
  })

  useEffect(() => {
    const settings = settingsQuery.data?.site_settings
    if (settings === undefined) {
      return
    }
    let cancelled = false
    void (async () => {
      const row = (settings ?? null) as SiteSettingsRow | null
      const [logo, favicon, seoOg] = await Promise.all([
        resolveMediaValue(row?.logo_file_id, row?.logo_alt),
        resolveMediaValue(row?.favicon_file_id, row?.favicon_alt),
        resolveMediaValue(row?.seo?.ogFileId, row?.seo?.ogFileAlt),
      ])
      if (cancelled) {
        return
      }
      const next: SiteSettingsFormState = {
        logo,
        favicon,
        phone: row?.contacts?.phone ?? "",
        email: row?.contacts?.email ?? "",
        address: row?.contacts?.address ?? "",
        hours: row?.hours ?? "",
        socials: (row?.socials ?? []).map((social) => ({ ...social })),
        legalName: row?.legal?.legalName ?? "",
        legalAddress: row?.legal?.legalAddress ?? "",
        inn: row?.legal?.inn ?? "",
        legalNote: row?.legal?.note ?? "",
        seoTitleTemplate: row?.seo?.metaTitleTemplate ?? "",
        seoDescription: row?.seo?.metaDescription ?? "",
        seoOg,
      }
      setForm(next)
      setInitialJson(JSON.stringify(next))
    })()
    return () => {
      cancelled = true
    }
  }, [settingsQuery.data])

  const isDirty = form !== null && JSON.stringify(form) !== initialJson
  useUnsavedChangesGuard(isDirty)

  const saveMutation = useMutation({
    mutationFn: () => {
      if (form === null) {
        throw new Error("Форма не загружена")
      }
      return contentApi.siteSettings.save(siteSettingsBody(form))
    },
    onSuccess: () => {
      toast.success("Настройки сайта сохранены")
      if (form !== null) {
        setInitialJson(JSON.stringify(form))
      }
      void queryClient.invalidateQueries({ queryKey: ["content"] })
    },
    onError: (error: Error) => {
      toast.error("Не удалось сохранить настройки", { description: error.message })
    },
  })

  const onPatch = (patch: Partial<SiteSettingsFormState>): void => {
    setForm((current) => (current === null ? current : { ...current, ...patch }))
  }

  const storeName = storeQuery.data?.stores?.[0]?.name

  if (settingsQuery.isLoading) {
    return (
      <Container className="p-6">
        <ListLoading rows={8} />
      </Container>
    )
  }

  if (settingsQuery.isError) {
    return (
      <Container className="p-6">
        <ListError
          message={(settingsQuery.error as Error).message}
          onRetry={() => void settingsQuery.refetch()}
        />
      </Container>
    )
  }

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading level="h2">Настройки сайта</Heading>
          <Text className="text-ui-fg-subtle" size="small">
            Публичные контактные данные, медиа и глобальные SEO витрины
          </Text>
        </div>
        <Text className="text-ui-fg-subtle" size="small" data-testid="store-name">
          Магазин: {storeName ?? "—"} (из настроек Medusa)
        </Text>
      </div>

      {form === null ? (
        <div className="px-6 py-6">
          <ListLoading rows={6} />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-6 px-6 py-6 md:grid-cols-2">
            <div className="flex flex-col gap-y-4">
              <Heading level="h3">Логотип и favicon</Heading>
              <MediaField
                label="Логотип"
                hint="Отображается в шапке витрины"
                value={form.logo}
                onChange={(logo) => onPatch({ logo })}
              />
              <MediaField
                label="Favicon"
                hint="Значок вкладки браузера. Поддерживаются JPEG, PNG и WebP — формат ICO/SVG не принимается серверной защитой загрузок"
                value={form.favicon}
                onChange={(favicon) => onPatch({ favicon })}
              />
            </div>

            <div className="flex flex-col gap-y-4">
              <Heading level="h3">Контакты</Heading>
              <FormField label="Телефон">
                <Input
                  value={form.phone}
                  onChange={(event) => onPatch({ phone: event.target.value })}
                  placeholder="+7 (000) 000-00-00"
                />
              </FormField>
              <FormField label="Email">
                <Input
                  value={form.email}
                  onChange={(event) => onPatch({ email: event.target.value })}
                  placeholder="info@example.com"
                />
              </FormField>
              <FormField label="Адрес">
                <Textarea
                  value={form.address}
                  onChange={(event) => onPatch({ address: event.target.value })}
                />
              </FormField>
              <FormField label="График работы" hint="Например: Ежедневно с 10:00 до 20:00">
                <Textarea
                  value={form.hours}
                  onChange={(event) => onPatch({ hours: event.target.value })}
                />
              </FormField>
            </div>

            <div className="flex flex-col gap-y-4">
              <div className="flex items-center justify-between">
                <Heading level="h3">Социальные сети</Heading>
                <Button
                  variant="secondary"
                  size="small"
                  onClick={() => onPatch({ socials: [...form.socials, { platform: "", url: "" }] })}
                >
                  Добавить
                </Button>
              </div>
              {form.socials.length === 0 && (
                <Text className="text-ui-fg-subtle" size="small">
                  Соцсети не заданы.
                </Text>
              )}
              {form.socials.map((row, index) => (
                <div key={index} className="flex items-end gap-x-2">
                  <Input
                    className="w-36"
                    value={row.platform}
                    placeholder="telegram"
                    onChange={(event) =>
                      onPatch({
                        socials: form.socials.map((current, currentIndex) =>
                          currentIndex === index
                            ? { ...current, platform: event.target.value }
                            : current
                        ),
                      })
                    }
                  />
                  <Input
                    className="flex-1"
                    value={row.url}
                    placeholder="https://t.me/…"
                    onChange={(event) =>
                      onPatch({
                        socials: form.socials.map((current, currentIndex) =>
                          currentIndex === index
                            ? { ...current, url: event.target.value }
                            : current
                        ),
                      })
                    }
                  />
                  <IconButton
                    variant="transparent"
                    size="small"
                    className="text-ui-tag-red-text"
                    aria-label="Удалить соцсеть"
                    onClick={() =>
                      onPatch({ socials: form.socials.filter((_, currentIndex) => currentIndex !== index) })
                    }
                  >
                    <TrashIcon />
                  </IconButton>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-y-4">
              <Heading level="h3">Юридическая информация</Heading>
              <FormField label="Юридическое название">
                <Input
                  value={form.legalName}
                  onChange={(event) => onPatch({ legalName: event.target.value })}
                />
              </FormField>
              <FormField label="Юридический адрес">
                <Textarea
                  value={form.legalAddress}
                  onChange={(event) => onPatch({ legalAddress: event.target.value })}
                />
              </FormField>
              <FormField label="ИНН">
                <Input value={form.inn} onChange={(event) => onPatch({ inn: event.target.value })} />
              </FormField>
              <FormField label="Примечание" hint="Демонстрационные реквизиты — замените данными магазина">
                <Textarea
                  value={form.legalNote}
                  onChange={(event) => onPatch({ legalNote: event.target.value })}
                />
              </FormField>
            </div>

            <div className="flex flex-col gap-y-4 md:col-span-2">
              <Heading level="h3">Глобальные SEO</Heading>
              <div className="flex flex-col gap-y-4 md:flex-row md:gap-x-6">
                <div className="flex-1">
                  <FormField
                    label="Шаблон meta title"
                    hint="Наследуется страницами без собственного title; %s — название материала"
                  >
                    <Input
                      value={form.seoTitleTemplate}
                      placeholder="%s — Demo Store"
                      onChange={(event) => onPatch({ seoTitleTemplate: event.target.value })}
                      data-testid="seo-title-template"
                    />
                  </FormField>
                </div>
                <div className="flex-1">
                  <FormField label="Meta description по умолчанию">
                    <Input
                      value={form.seoDescription}
                      onChange={(event) => onPatch({ seoDescription: event.target.value })}
                    />
                  </FormField>
                </div>
              </div>
              <MediaField
                label="OG-изображение по умолчанию"
                hint="Картинка по умолчанию для соцсетей и мессенджеров"
                value={form.seoOg}
                onChange={(seoOg) => onPatch({ seoOg })}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-x-3 px-6 py-4">
            {isDirty ? <UnsavedBadge /> : null}
            <Button
              onClick={() => saveMutation.mutate()}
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

export default SiteSettingsPage
