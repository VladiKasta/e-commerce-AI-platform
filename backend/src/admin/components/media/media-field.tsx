import { useRef, useState } from "react"
import type { ChangeEvent } from "react"
import { Button, IconButton, Input, Label, Text, toast } from "@medusajs/ui"

import {
  isAllowedImageExtension,
  uploadImageFile,
  ALLOWED_IMAGE_EXTENSIONS,
} from "../../lib/uploads"

/**
 * MediaField — переиспользуемое поле одного изображения для Medusa Admin
 * (этап 7.6): загрузка через штатный POST /admin/uploads, состояние
 * загрузки, preview, alt, замена, удаление ссылки из формы, ошибки.
 *
 * Значение — {fileId, url, alt}: file_id хранится на серверных моделях
 * контента (пары file_id+alt), URL используется для preview.
 *
 * ВАЖНО: «Удалить» очищает только поле формы (ссылку), физический файл
 * File Module не удаляется — повторное использование возможно, а защита
 * от удаления используемого файла — middleware DELETE /admin/uploads/:id.
 *
 * Используется (этапы 7.7–8): обложки новостей, баннеры (в т.ч.
 * мобильные), hero главной, логотип, favicon, OG image, SEO-изображения.
 */

export interface MediaValue {
  fileId: string
  url: string
  alt: string
}

export interface MediaFieldProps {
  value: MediaValue | null
  onChange: (value: MediaValue | null) => void
  label: string
  hint?: string
  disabled?: boolean
  error?: string
  /** Дополнительное ограничение accept для файлового диалога (по умолчанию — изображения). */
  accept?: string
}

const DEFAULT_ACCEPT = "image/jpeg,image/png,image/webp"

export const MediaField = ({
  value,
  onChange,
  label,
  hint,
  disabled = false,
  error,
  accept = DEFAULT_ACCEPT,
}: MediaFieldProps) => {
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [replaceMode, setReplaceMode] = useState(false)

  const pickFile = (mode: "upload" | "replace") => {
    if (disabled || uploading) return
    setReplaceMode(mode === "replace")
    inputRef.current?.click()
  }

  const onFileChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    // Сброс value input-а: повторный выбор того же файла снова вызывает change.
    event.target.value = ""
    if (!file) return
    if (!isAllowedImageExtension(file.name)) {
      toast.error(
        `Формат не поддерживается: разрешены ${ALLOWED_IMAGE_EXTENSIONS.join(", ")}`
      )
      return
    }
    setUploading(true)
    try {
      const uploaded = await uploadImageFile(file)
      onChange({
        fileId: uploaded.id,
        url: uploaded.url,
        alt: value?.alt ?? "",
      })
      setReplaceMode(false)
    } catch (uploadError) {
      toast.error(
        uploadError instanceof Error
          ? uploadError.message
          : "Не удалось загрузить изображение"
      )
    } finally {
      setUploading(false)
    }
  }

  const removeValue = () => {
    onChange(null)
  }

  const setAlt = (alt: string) => {
    if (!value) return
    onChange({ ...value, alt })
  }

  return (
    <div className="flex flex-col gap-y-2" data-testid="media-field">
      <Label size="small" weight="plus">
        {label}
      </Label>

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={onFileChosen}
        data-testid="media-field-input"
      />

      {!value ? (
        <Button
          type="button"
          variant="secondary"
          size="small"
          isLoading={uploading}
          disabled={disabled || uploading}
          onClick={() => pickFile("upload")}
          data-testid="media-field-upload"
        >
          Загрузить изображение
        </Button>
      ) : (
        <div className="flex flex-col gap-y-2 rounded-lg border border-ui-border-base bg-ui-bg-base p-2">
          <div className="flex items-start gap-x-2">
            <img
              src={value.url}
              alt={value.alt}
              className="max-h-28 w-auto max-w-full rounded-md border border-ui-border-base"
            />
            <div className="flex flex-col gap-y-1">
              <IconButton
                type="button"
                size="small"
                variant="transparent"
                disabled={disabled || uploading}
                onClick={() => pickFile("replace")}
                aria-label="Заменить изображение"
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
                  <path d="M13.5 4.5 15.5 6.5l-7 7-3 .5.5-3 .5-3" />
                  <path d="m11 7 2-2" />
                </svg>
              </IconButton>
              <IconButton
                type="button"
                size="small"
                variant="transparent"
                disabled={disabled || uploading}
                onClick={removeValue}
                aria-label="Удалить изображение из формы"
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
                  <path d="M4 6h12M8 6V4.5A1.5 1.5 0 0 1 9.5 3h1A1.5 1.5 0 0 1 12 4.5V6m2 0-.7 10a2 2 0 0 1-2 1.9H8.7a2 2 0 0 1-2-1.9L6 6" />
                </svg>
              </IconButton>
            </div>
          </div>
          <Input
            value={value.alt}
            onChange={(event) => setAlt(event.target.value)}
            placeholder="Alt-текст (обязателен для доступности и SEO)"
            disabled={disabled || uploading}
            data-testid="media-field-alt"
          />
          {uploading && (
            <Text size="xsmall" className="text-ui-fg-subtle">
              Загрузка…
            </Text>
          )}
          {replaceMode && (
            <Text size="xsmall" className="text-ui-fg-subtle">
              Выберите новый файл — он заменит текущий
            </Text>
          )}
        </div>
      )}

      {hint && !error && (
        <Text size="xsmall" className="text-ui-fg-subtle">
          {hint}
        </Text>
      )}
      {error && (
        <Text size="xsmall" className="text-ui-fg-error">
          {error}
        </Text>
      )}
      <Text size="xsmall" className="text-ui-fg-subtle">
        Удаление из формы не удаляет физический файл. Разрешены:{" "}
        {ALLOWED_IMAGE_EXTENSIONS.join(", ")}.
      </Text>
    </div>
  )
}
