import { useQuery } from "@tanstack/react-query"
import { Alert, Label, Select, Text } from "@medusajs/ui"

import { contentApi } from "../../lib/content-api"
import type { PageTemplateRow } from "../../lib/content-api"
import { isUnavailablePageTemplate } from "../../lib/content-form-utils"

/**
 * Поле «Шаблон страницы» (этап 7.9, решение №48) для форм создания и
 * редактирования страниц. Список — из read-only Admin API
 * (GET /admin/content/page-templates), единственный реестр идентификаторов
 * — modules/content/page-templates.ts (тот же источник, что валидирует
 * записи на сервере).
 *
 * Состояния реестра НЕ подменяются пустым списком: loading — disabled
 * Select, error — Alert с повтором, честная пустота — прямое сообщение.
 * Текущее значение, отсутствующее в реестре (шаблон удален
 * разработчиком), НЕ скрывается: предупреждение показывает исходный
 * идентификатор и предлагает выбрать зарегистрированный шаблон;
 * сохранение другого поля страницы остается возможным.
 *
 * Ложный визуальный предпросмотр не показывается: Vue-компоненты
 * шаблонов реализуются на этапе 10.
 */

export const PageTemplateSelect = ({
  value,
  onChange,
  disabled = false,
}: {
  value: string
  onChange: (template: string) => void
  disabled?: boolean
}) => {
  const registryQuery = useQuery({
    queryKey: ["content", "page-templates"],
    queryFn: () => contentApi.pageTemplates.list(),
  })

  const templates: PageTemplateRow[] = registryQuery.data?.page_templates ?? []
  const registeredIds = new Set(templates.map((template) => template.id))
  const selected = templates.find((template) => template.id === value) ?? null
  const unavailable = !registryQuery.isLoading && isUnavailablePageTemplate(value, registeredIds)

  return (
    <div className="flex flex-col gap-y-1.5" data-testid="page-template-field">
      <Label size="small" weight="plus">
        Шаблон страницы
      </Label>

      {registryQuery.isLoading ? (
        <>
          <Select
            value="loading"
            onValueChange={() => undefined}
            disabled
            data-testid="page-template-loading"
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              <Select.Item value="loading">Загрузка шаблонов…</Select.Item>
            </Select.Content>
          </Select>
          <Text size="xsmall" className="text-ui-fg-subtle">
            Загружается реестр шаблонов…
          </Text>
        </>
      ) : registryQuery.isError ? (
        <>
          <Alert variant="error" data-testid="page-template-error">
            Не удалось загрузить реестр шаблонов:{" "}
            {(registryQuery.error as Error | undefined)?.message ?? "нет соединения с Medusa"}
          </Alert>
          <button
            type="button"
            className="txt-compact-small text-ui-fginteractive hover:text-ui-fg-subtle self-start"
            onClick={() => void registryQuery.refetch()}
          >
            Повторить загрузку
          </button>
        </>
      ) : templates.length === 0 ? (
        <Alert variant="warning" data-testid="page-template-empty">
          Реестр шаблонов пуст — страница будет отображена стандартным шаблоном (default)
        </Alert>
      ) : (
        <>
          <Select
            value={value === "" ? "default" : value}
            onValueChange={onChange}
            disabled={disabled}
            data-testid="page-template"
          >
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              {templates.map((template) => (
                <Select.Item key={template.id} value={template.id}>
                  {template.label}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
          <Text size="xsmall" className="text-ui-fg-subtle" data-testid="page-template-description">
            {selected
              ? selected.description
              : unavailable
                ? "Выбранный шаблон недоступен — выберите зарегистрированный шаблон"
                : templates[0]?.description}
          </Text>
        </>
      )}

      {unavailable && (
        <div className="mt-1" data-testid="page-template-unavailable">
          <Alert variant="warning">
            Шаблон «{value}» отсутствует в реестре (удален из проекта). Страница
            отображается стандартным шаблоном; выберите другой шаблон, чтобы
            заменить его. Содержание страницы не затронуто.
          </Alert>
        </div>
      )}
    </div>
  )
}
