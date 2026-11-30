import { useRef } from "react"
import type { ChangeEvent } from "react"
import { Button, toast } from "@medusajs/ui"

import {
  isAllowedImageExtension,
  uploadImageFile,
  imageAltFromFilename,
  ALLOWED_IMAGE_EXTENSIONS,
} from "../../lib/uploads"
import type { RichTextEditorHandle } from "../rich-text/rich-text-editor"

/**
 * RichTextImageUploadButton — кнопка вставки изображения в RichTextEditor
 * (этап 7.6): выбор файла → штатный POST /admin/uploads → вставка
 * Markdown-изображения ![alt](url) в текущую позицию курсора.
 *
 * alt по умолчанию берется из имени файла (редактируется в Markdown);
 * URL проходит серверную защиту загрузок, редактор и серверная валидация
 * 7.5 принимают только http(s)/путь от корня.
 */

export interface RichTextImageUploadButtonProps {
  /** handle RichTextEditor (ref) — вставка выполняется в его курсор. */
  editor: RichTextEditorHandle | null
  disabled?: boolean
}

export const RichTextImageUploadButton = ({
  editor,
  disabled = false,
}: RichTextImageUploadButtonProps) => {
  const inputRef = useRef<HTMLInputElement>(null)
  const uploadingRef = useRef(false)

  const onFileChosen = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    event.target.value = ""
    if (!file || uploadingRef.current) return
    if (!editor) {
      toast.error("Редактор недоступен")
      return
    }
    if (!isAllowedImageExtension(file.name)) {
      toast.error(
        `Формат не поддерживается: разрешены ${ALLOWED_IMAGE_EXTENSIONS.join(", ")}`
      )
      return
    }
    uploadingRef.current = true
    try {
      const uploaded = await uploadImageFile(file)
      const inserted = editor.insertImage(uploaded.url, imageAltFromFilename(file.name))
      if (!inserted) {
        toast.error("Не удалось вставить изображение в редактор")
      }
    } catch (uploadError) {
      toast.error(
        uploadError instanceof Error ? uploadError.message : "Не удалось загрузить изображение"
      )
    } finally {
      uploadingRef.current = false
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={onFileChosen}
        data-testid="rich-text-image-input"
      />
      <Button
        type="button"
        size="small"
        variant="secondary"
        disabled={disabled || !editor}
        onClick={() => inputRef.current?.click()}
        data-testid="rich-text-image-button"
      >
        Изображение
      </Button>
    </>
  )
}
