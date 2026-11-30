import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import {
  Alert,
  Button,
  Container,
  Drawer,
  Heading,
  Text,
  toast,
  usePrompt,
} from "@medusajs/ui"

import { SeoForm } from "../content/seo-form"
import { useUnsavedChangesGuard } from "../content/list-states"
import { adminFetch } from "../../lib/admin-fetch"
import { resolveMediaValue } from "../../lib/content-api"
import type { CommerceSeoFormValue } from "../../lib/content-form-utils"
import {
  SEO_TEXT_LIMIT,
  commerceSeoMetadataPatch,
  commerceSeoOgPair,
  commerceSeoSnapshot,
  commerceSeoToForm,
  isCommerceSeoDirty,
  isCommerceSeoEmpty,
} from "../../lib/commerce-seo"

/**
 * CommerceSeoWidget — общий виджет управления `metadata.seo` в карточках
 * товара/категории/коллекции Medusa Admin (этап 8.3).
 *
 * Архитектура (docs/seo.md §4, §6): компактная карточка-сводка в
 * подтвержденной widget-зоне + кнопка редактирования → штатный Drawer
 * Medusa UI с полной SEO-формой (SeoForm 7.7 в коммерческом режиме 8.3).
 *
 * Данные и сохранение — ТОЛЬКО штатные Admin API:
 * - чтение: retrieve-маршрут сущности (metadata входит в defaults);
 * - запись: update-маршрут (POST) с телом `{ metadata: { seo: … } }` —
 *   merge-семантика ядра заменяет seo целиком и сохраняет чужие ключи;
 *   `metadata: null`/`{}` виджетом не отправляются никогда (риск Р1).
 *
 * Конкурентное редактирование (8.3 §11) — минимальная защита: перед
 * сохранением свежий retrieve сравнивается каноническим снимком seo с
 * моментом открытия формы; расхождение → понятное предупреждение
 * (пользователь может сохранить поверх или отменить). Это НЕ атомарный
 * optimistic locking — окно гонки закрывается только на время запроса
 * (задокументировано для 8.5).
 *
 * Устаревшие данные (до 8.2 произвольные metadata.seo): форма не падает
 * и ничего не удаляет автоматически — некорректные части показываются
 * предупреждением; фактическое исправление происходит при сохранении
 * (seo заменяется валидным объектом целиком).
 */

export interface CommerceSeoEntityConfig {
  /** Заголовок карточки: «SEO товара» / «SEO категории» / «SEO коллекции». */
  heading: string
  /** Ключ сущности в ответе штатного retrieve-маршрута. */
  entityKey: "product" | "product_category" | "collection"
  /** Штатный Admin retrieve-маршрут (metadata — в defaults). */
  retrievePath: (id: string) => string
  /** Штатный Admin update-маршрут (POST, соглашение Medusa). */
  updatePath: (id: string) => string
  /** Префикс ключей React Query виджета (инвалидация после сохранения). */
  queryKey: readonly unknown[]
}

type EntityBody = { metadata?: unknown }

const readEntity = (
  data: Record<string, EntityBody> | undefined,
  key: string
): EntityBody | null => data?.[key] ?? null

/** Подпись состояния robots для сводки. */
const robotsLabel = (value: boolean | undefined): string =>
  value === undefined ? "наследуется" : value ? "разрешено" : "запрещено"

const truncate = (value: string, max: number): string =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value

const SummaryRow = ({
  label,
  value,
  testId,
}: {
  label: string
  value: string
  testId: string
}) => (
  <div className="flex items-start justify-between gap-x-3 px-6 py-2.5">
    <Text size="small" className="shrink-0 text-ui-fg-subtle">
      {label}
    </Text>
    <Text size="small" className="min-w-0 truncate text-right" data-testid={testId}>
      {value}
    </Text>
  </div>
)

const CardSkeleton = () => (
  <div className="flex flex-col gap-y-1 px-6 py-4">
    {[0, 1, 2, 3].map((row) => (
      <div key={row} className="h-6 animate-pulse rounded-md bg-ui-bg-subtle" />
    ))}
  </div>
)

export const CommerceSeoWidget = ({
  data,
  config,
}: {
  data: { id: string }
  config: CommerceSeoEntityConfig
}) => {
  const entityId = data.id
  const queryClient = useQueryClient()
  const prompt = usePrompt()

  const entityQuery = useQuery({
    queryKey: [...config.queryKey, entityId],
    queryFn: () => adminFetch<Record<string, EntityBody>>(config.retrievePath(entityId)),
  })

  const metadata = readEntity(entityQuery.data, config.entityKey)?.metadata
  // Сводка карточки — чистый разбор без резолва OG-URL (только наличие).
  const summary = useMemo(() => commerceSeoToForm(metadata), [metadata])

  // ── Drawer: форма и её состояние ────────────────────────────────────────
  const [open, setOpen] = useState(false)
  const [opening, setOpening] = useState(false)
  const [form, setForm] = useState<CommerceSeoFormValue | null>(null)
  const [initialForm, setInitialForm] = useState<CommerceSeoFormValue | null>(null)
  /** Канонический снимок seo на момент открытия (проверка конфликтов). */
  const [snapshot, setSnapshot] = useState("")
  const [drawerWarnings, setDrawerWarnings] = useState<string[]>([])
  const [formError, setFormError] = useState<string | null>(null)

  const dirty =
    form !== null && initialForm !== null && isCommerceSeoDirty(initialForm, form)
  const initialEmpty = initialForm !== null && isCommerceSeoEmpty(initialForm)

  useUnsavedChangesGuard(open && dirty)

  const openDrawer = async (): Promise<void> => {
    setFormError(null)
    setOpening(true)
    setOpen(true)
    try {
      // Свежие данные при открытии: снимок для проверки конфликтов и
      // форма стартуют с актуального состояния сущности.
      const fresh = await entityQuery.refetch()
      const rawMetadata = readEntity(fresh.data, config.entityKey)?.metadata
      const ogPair = commerceSeoOgPair(rawMetadata)
      // URL существующего OG-файла — штатный GET /admin/uploads/:id;
      // отсутствующий файл → null (деградация как у контента 7.7).
      const ogMedia = await resolveMediaValue(ogPair.fileId, ogPair.alt)
      const parse = commerceSeoToForm(rawMetadata, ogMedia)
      setForm(parse.form)
      setInitialForm(parse.form)
      setSnapshot(commerceSeoSnapshot(rawMetadata))
      setDrawerWarnings(parse.warnings)
    } finally {
      setOpening(false)
    }
  }

  const writeMutation = useMutation({
    mutationFn: (variables: { body: Record<string, unknown>; successMessage: string }) =>
      adminFetch(config.updatePath(entityId), {
        method: "POST",
        body: variables.body,
      }),
    onSuccess: (_result, variables) => {
      toast.success(variables.successMessage)
      setOpen(false)
      void queryClient.invalidateQueries({ queryKey: config.queryKey })
    },
    onError: (error: Error) => {
      toast.error("Не удалось сохранить SEO", { description: error.message })
    },
  })

  /**
   * Проверка актуальности перед записью: свежий retrieve → канонический
   * снимок seo ≠ снимку на момент открытия → предупреждение. Согласие
   * пользователя = осознанная запись поверх («last-write-wins»).
   */
  const ensureNotStale = async (): Promise<boolean> => {
    try {
      const fresh = await adminFetch<Record<string, EntityBody>>(
        config.retrievePath(entityId)
      )
      const freshMetadata = readEntity(fresh, config.entityKey)?.metadata
      if (commerceSeoSnapshot(freshMetadata) === snapshot) {
        return true
      }
      return await prompt({
        title: "SEO был изменен независимо",
        description:
          "Пока форма была открыта, SEO-блок этой сущности был изменен " +
          "другим администратором или процессом. Сохранить ваши значения поверх?",
        confirmText: "Сохранить поверх",
        cancelText: "Отмена",
      })
    } catch (error) {
      toast.error("Не удалось проверить актуальность SEO", {
        description: error instanceof Error ? error.message : undefined,
      })
      return false
    }
  }

  const onSave = async (): Promise<void> => {
    if (form === null) {
      return
    }
    if (form.seoText.length > SEO_TEXT_LIMIT) {
      setFormError(
        `SEO-текст превышает лимит сервера: ${form.seoText.length} из ${SEO_TEXT_LIMIT} символов — сократите текст`
      )
      return
    }
    setFormError(null)
    if (!(await ensureNotStale())) {
      return
    }
    writeMutation.mutate({
      body: commerceSeoMetadataPatch(form),
      successMessage: "SEO сохранено",
    })
  }

  /** Полная очистка блока — спец-значение `seo: ""` (удаление ключа). */
  const onClearAll = async (): Promise<void> => {
    const confirmed = await prompt({
      title: "Очистить весь SEO-блок?",
      description:
        "Будут удалены все SEO-поля сущности: meta-теги, H1, canonical URL, " +
        "robots, OG-изображение и SEO-текст. Другие ключи metadata не " +
        "затрагиваются; физический файл OG-изображения не удаляется.",
      variant: "danger",
      confirmText: "Очистить SEO",
      cancelText: "Отмена",
    })
    if (!confirmed) {
      return
    }
    if (!(await ensureNotStale())) {
      return
    }
    writeMutation.mutate({
      body: { metadata: { seo: "" } },
      successMessage: "SEO-блок очищен",
    })
  }

  /** Закрытие Drawer с несохраненными изменениями — только с подтверждением. */
  const requestClose = async (): Promise<void> => {
    if (!dirty) {
      setOpen(false)
      return
    }
    const confirmed = await prompt({
      title: "Закрыть без сохранения?",
      description: "Несохраненные изменения SEO-блока будут потеряны.",
      confirmText: "Закрыть",
      cancelText: "Продолжить редактирование",
    })
    if (confirmed) {
      setOpen(false)
    }
  }

  const resetForm = (): void => {
    if (initialForm !== null) {
      setForm(initialForm)
      setFormError(null)
    }
  }

  // ── Карточка-сводка ─────────────────────────────────────────────────────
  return (
    <>
      <Container className="divide-y p-0" data-testid="commerce-seo-widget">
        <div className="flex items-start justify-between gap-x-3 px-6 py-4">
          <div className="flex flex-col gap-1">
            <Heading level="h3">{config.heading}</Heading>
            <Text className="text-ui-fg-subtle" size="small">
              Meta-теги, robots, OG-изображение и SEO-текст — хранятся в
              metadata.seo, остальные ключи metadata не затрагиваются
            </Text>
          </div>
          <Button
            size="small"
            variant="secondary"
            onClick={() => void openDrawer()}
            disabled={entityQuery.isLoading || entityQuery.isError}
            data-testid="commerce-seo-edit"
          >
            Редактировать
          </Button>
        </div>

        {entityQuery.isLoading && <CardSkeleton />}

        {entityQuery.isError && (
          <div className="flex flex-col items-center gap-y-2 px-6 py-6">
            <Text className="text-ui-fg-subtle" size="small">
              Не удалось загрузить SEO
            </Text>
            <Button
              variant="secondary"
              size="small"
              onClick={() => void entityQuery.refetch()}
              data-testid="commerce-seo-retry"
            >
              Повторить
            </Button>
          </div>
        )}

        {!entityQuery.isLoading && !entityQuery.isError && (
          <>
            {summary.warnings.length > 0 && (
              <div className="px-6 py-2.5">
                <Alert variant="warning">
                  SEO-данные содержат некорректные элементы — откройте
                  редактирование, чтобы исправить или явно очистить их
                </Alert>
              </div>
            )}
            <SummaryRow
              label="Meta title"
              value={summary.form.metaTitle.trim() ? truncate(summary.form.metaTitle.trim(), 80) : "—"}
              testId="seo-summary-title"
            />
            <SummaryRow
              label="Meta description"
              value={
                summary.form.metaDescription.trim()
                  ? truncate(summary.form.metaDescription.trim(), 100)
                  : "—"
              }
              testId="seo-summary-description"
            />
            <SummaryRow
              label="H1"
              value={summary.form.h1.trim() ? truncate(summary.form.h1.trim(), 60) : "—"}
              testId="seo-summary-h1"
            />
            <SummaryRow
              label="Индексация"
              value={robotsLabel(summary.form.robotsIndex)}
              testId="seo-summary-robots-index"
            />
            <SummaryRow
              label="Переход по ссылкам"
              value={robotsLabel(summary.form.robotsFollow)}
              testId="seo-summary-robots-follow"
            />
            <SummaryRow
              label="OG-изображение"
              value={summary.hasOgFile ? "задано" : "—"}
              testId="seo-summary-og"
            />
            <SummaryRow
              label="SEO-текст"
              value={
                summary.form.seoText.trim()
                  ? `задан (${summary.form.seoText.length.toLocaleString("ru-RU")} симв.)`
                  : "—"
              }
              testId="seo-summary-text"
            />
          </>
        )}
      </Container>

      <Drawer
        open={open}
        onOpenChange={(next) => {
          if (next) {
            setOpen(true)
          } else {
            void requestClose()
          }
        }}
      >
        <Drawer.Content>
          <Drawer.Header>
            <Drawer.Title>{config.heading}</Drawer.Title>
            <Drawer.Description className="text-ui-fg-subtle">
              Сохраняются только SEO-поля (metadata.seo)
            </Drawer.Description>
          </Drawer.Header>
          {/* overflow обязателен: штатный Drawer.Body не скроллится сам
              (flex-1 без min-height:0), длинная форма без него переполняет
              диалог — найдено живой приемкой 8.3 */}
          <Drawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
            {opening && (
              <div className="flex flex-col gap-y-2">
                {[0, 1, 2, 3, 4, 5].map((row) => (
                  <div key={row} className="h-8 animate-pulse rounded-md bg-ui-bg-subtle" />
                ))}
              </div>
            )}

            {!opening && drawerWarnings.length > 0 && (
              <Alert variant="warning" data-testid="seo-legacy-warning">
                <div className="flex flex-col gap-y-1">
                  {drawerWarnings.map((warning) => (
                    <Text key={warning} size="small">
                      {warning}
                    </Text>
                  ))}
                </div>
              </Alert>
            )}

            {!opening && form !== null && (
              <SeoForm
                commerce
                value={form}
                onChange={(next) => {
                  setForm(next)
                  setFormError(null)
                }}
              />
            )}

            {!opening && form !== null && formError !== null && (
              <Alert variant="error" data-testid="seo-form-error">
                {formError}
              </Alert>
            )}

            {!opening && form !== null && (
              <div className="flex flex-col gap-y-2">
                <Button
                  variant="danger"
                  size="small"
                  className="self-start"
                  disabled={initialEmpty || writeMutation.isPending}
                  onClick={() => void onClearAll()}
                  data-testid="seo-clear-all"
                >
                  Очистить весь SEO-блок
                </Button>
                {initialEmpty && (
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    SEO-блок уже пуст
                  </Text>
                )}
              </div>
            )}
          </Drawer.Body>
          <Drawer.Footer>
            <div className="flex items-center gap-x-3">
              <Button
                size="small"
                variant="secondary"
                disabled={!dirty || writeMutation.isPending}
                onClick={resetForm}
                data-testid="seo-revert"
              >
                Отменить изменения
              </Button>
              <Button
                size="small"
                variant="primary"
                isLoading={writeMutation.isPending}
                disabled={opening || form === null}
                onClick={() => void onSave()}
                data-testid="seo-save"
              >
                Сохранить
              </Button>
              {dirty && (
                <Text size="xsmall" className="text-ui-fg-subtle" data-testid="seo-dirty-badge">
                  Есть несохраненные изменения
                </Text>
              )}
            </div>
          </Drawer.Footer>
        </Drawer.Content>
      </Drawer>
    </>
  )
}
