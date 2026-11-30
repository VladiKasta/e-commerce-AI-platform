import { useEffect, useRef, useState } from "react"
import { IconButton, Input, Label, Text } from "@medusajs/ui"

import { slugify } from "../../lib/content-form-utils"

/**
 * SlugField — поле slug с предложением из названия (этап 7.7).
 *
 * Пока администратор не начал вводить slug вручную, значение автоматически
 * предлагается из названия (транслитерация RU → kebab-case); кнопка «из
 * названия» возвращает автогенерацию. Уникальность, kebab-case и
 * зарезервированные имена проверяет сервер 7.5 — его сообщение показывается
 * как ошибка поля.
 */

export interface SlugFieldProps {
  value: string
  onChange: (value: string) => void
  /** Название-источник предложения; null/undefined — предложения нет. */
  suggestFrom?: string | null
  disabled?: boolean
  error?: string
}

export const SlugField = ({
  value,
  onChange,
  suggestFrom,
  disabled = false,
  error,
}: SlugFieldProps) => {
  const [manual, setManual] = useState(false)
  // Стабильная ссылка на onChange для эффекта автопредложения.
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    if (suggestFrom !== undefined && suggestFrom !== null && !manual) {
      onChangeRef.current(slugify(suggestFrom))
    }
  }, [suggestFrom, manual])

  return (
    <div className="flex flex-col gap-y-1.5" data-testid="slug-field">
      <div className="flex items-center justify-between">
        <Label size="small" weight="plus">
          Slug
        </Label>
        {suggestFrom !== undefined && suggestFrom !== null && (
          <IconButton
            type="button"
            size="small"
            variant="transparent"
            disabled={disabled}
            aria-label="Предложить slug из названия"
            title="Предложить slug из названия"
            onClick={() => setManual(false)}
            data-testid="slug-suggest"
          >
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
              <path d="M16.5 3.5a2.1 2.1 0 0 0-3 0l-1 1 3 3 1-1a2.1 2.1 0 0 0 0-3Z" />
              <path d="M14 7.5 5 16.5l-2.5.5.5-2.5 9-9" />
            </svg>
          </IconButton>
        )}
      </div>
      <div className="flex items-center gap-x-2">
        <Input
          value={value}
          onChange={(event) => {
            setManual(true)
            onChange(event.target.value)
          }}
          placeholder="page-url"
          disabled={disabled}
          data-testid="slug-input"
        />
      </div>
      {error ? (
        <Text size="xsmall" className="text-ui-fg-error">
          {error}
        </Text>
      ) : (
        <Text size="xsmall" className="text-ui-fg-subtle">
          Адрес материала: строчные латиница, цифры, дефисы. Зарезервированные имена
          (catalog, news, cart…) и занятые slug отклоняет сервер
        </Text>
      )}
    </div>
  )
}
