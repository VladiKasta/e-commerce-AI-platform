import { useEffect, useRef, useState } from "react"
import type { ChangeEvent, ReactNode } from "react"
import { Input, Label, Select, Text, Textarea } from "@medusajs/ui"

import { RichTextEditor } from "../rich-text/rich-text-editor"
import type { RichTextEditorHandle } from "../rich-text/rich-text-editor"
import { RichTextImageUploadButton } from "../media/rich-text-image-upload-button"
import { MediaField } from "../media/media-field"
import { SeoForm } from "./seo-form"
import { SlugField } from "./slug-field"
import { PageTemplateSelect } from "./page-template-select"
import type {
  MaterialFormState,
  NewsFormState,
  PageFormState,
} from "../../lib/content-form-utils"
import { localInputToUtc } from "../../lib/content-form-utils"
import type { NewsCategoryRow } from "../../lib/content-api"

/**
 * Общие поля форм материалов контента (этап 7.7): страницы (создание и
 * редактирование) и новости (+ анонс, рубрика, обложка). Переиспользуются
 * маршрутами /content/pages/* и /content/news/*.
 */

/** Обернутое поле с подписью (единая типографика форм контента). */
export const FormField = ({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) => (
  <div className="flex flex-col gap-y-1.5">
    <Label size="small" weight="plus">
      {label}
    </Label>
    {children}
    {hint && (
      <Text size="xsmall" className="text-ui-fg-subtle">
        {hint}
      </Text>
    )}
  </div>
)

/**
 * Редактор тела + кнопка вставки изображений + SEO-блок.
 * Общий для форм страниц и новостей.
 */
const BodyAndSeoFields = ({
  form,
  onPatch,
  disabled,
  bodyLabel,
}: {
  form: MaterialFormState
  onPatch: (patch: Partial<MaterialFormState>) => void
  disabled: boolean
  bodyLabel: string
}) => {
  const editorRef = useRef<RichTextEditorHandle | null>(null)
  // Реф редактора заполняется после монтирования — перерисовка активирует
  // кнопку вставки изображений (без неё она осталась бы disabled до первого ввода).
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])

  return (
    <>
      <Label>Зарегистрированные формы (slug через запятую)
        <Input disabled={disabled} value={(form.formSlugs ?? []).join(", ")} onChange={e => onPatch({ formSlugs: e.target.value.split(",").map(v => v.trim()).filter(Boolean) })} />
      </Label>
      <div className="flex flex-col gap-y-2">
        <div className="flex items-center justify-between">
          <Label size="small" weight="plus">
            {bodyLabel}
          </Label>
          <RichTextImageUploadButton
            editor={mounted ? editorRef.current : null}
            disabled={disabled}
          />
        </div>
        <RichTextEditor
          ref={editorRef}
          value={form.body}
          onChange={(body) => onPatch({ body })}
          placeholder="Текст материала…"
          disabled={disabled}
        />
      </div>

      <div className="flex flex-col gap-y-3">
        <Label size="small" weight="plus">
          SEO
        </Label>
        <SeoForm value={form.seo} onChange={(seo) => onPatch({ seo })} disabled={disabled} />
      </div>
    </>
  )
}

/** Дата публикации: у опубликованного материала — фиксированная (только чтение). */
const PublishedAtField = ({
  form,
  onPatch,
  disabled,
  isPublished,
}: {
  form: MaterialFormState
  onPatch: (patch: Partial<MaterialFormState>) => void
  disabled: boolean
  isPublished: boolean
}) =>
  isPublished ? (
    <FormField
      label="Дата публикации"
      hint="Зафиксирована первой публикацией — семантика даты не изменяется"
    >
      <Input value={form.publishedAt} disabled readOnly />
    </FormField>
  ) : (
    <FormField
      label="Дата публикации"
      hint="Необязательная редакционная дата; иначе — момент первой публикации"
    >
      <Input
        type="datetime-local"
        value={form.publishedAt}
        onChange={(event: ChangeEvent<HTMLInputElement>) =>
          onPatch({ publishedAt: event.target.value })
        }
        disabled={disabled}
        data-testid="material-published-at"
      />
      {form.publishedAt && (
        <Text size="xsmall" className="text-ui-fg-subtle">
          Сохранится как UTC: {localInputToUtc(form.publishedAt)}
        </Text>
      )}
    </FormField>
  )

export interface MaterialFieldsProps {
  form: MaterialFormState
  onPatch: (patch: Partial<MaterialFormState>) => void
  /** Источник предложения slug (обычно title) — только при создании. */
  suggestSlugFrom?: string | null
  disabled?: boolean
  /** Материал опубликован: редакционная дата фиксируется первой публикацией. */
  isPublished: boolean
}

export interface PageFieldsProps extends MaterialFieldsProps {
  form: PageFormState
  onPatch: (patch: Partial<PageFormState>) => void
}

export const PageFormFields = ({
  form,
  onPatch,
  suggestSlugFrom,
  disabled = false,
  isPublished,
}: PageFieldsProps) => (
  <div className="flex flex-col gap-y-6">
    <FormField label="Название">
      <Input
        value={form.title}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onPatch({ title: event.target.value })}
        placeholder="Например: Доставка и оплата"
        disabled={disabled}
        data-testid="material-title"
      />
    </FormField>

    <SlugField
      value={form.slug}
      onChange={(slug) => onPatch({ slug })}
      suggestFrom={suggestSlugFrom ?? null}
      disabled={disabled}
    />

    <PublishedAtField form={form} onPatch={onPatch} disabled={disabled} isPublished={isPublished} />

    <PageTemplateSelect
      value={form.template}
      onChange={(template) => onPatch({ template })}
      disabled={disabled}
    />

    <BodyAndSeoFields
      form={form}
      onPatch={onPatch}
      disabled={disabled}
      bodyLabel="Содержание (Markdown)"
    />
  </div>
)

export interface NewsFieldsProps {
  form: NewsFormState
  onPatch: (patch: Partial<NewsFormState>) => void
  suggestSlugFrom?: string | null
  disabled?: boolean
  isPublished: boolean
  categories: NewsCategoryRow[]
}

export const NewsFormFields = ({
  form,
  onPatch,
  suggestSlugFrom,
  disabled = false,
  isPublished,
  categories,
}: NewsFieldsProps) => (
  <div className="flex flex-col gap-y-6">
    <FormField label="Заголовок">
      <Input
        value={form.title}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onPatch({ title: event.target.value })}
        placeholder="Например: Новая коллекция в каталоге"
        disabled={disabled}
        data-testid="material-title"
      />
    </FormField>

    <SlugField
      value={form.slug}
      onChange={(slug) => onPatch({ slug })}
      suggestFrom={suggestSlugFrom ?? null}
      disabled={disabled}
    />

    <FormField label="Анонс" hint="Короткое вступление для списков новостей">
      <Textarea
        value={form.excerpt}
        onChange={(event) => onPatch({ excerpt: event.target.value })}
        placeholder="1–2 предложения о новости"
        disabled={disabled}
        data-testid="news-excerpt"
      />
    </FormField>

    <div className="flex flex-col gap-y-6 md:flex-row md:gap-x-6">
      <div className="flex-1">
        <NewsCategorySelect
          value={form.categoryId}
          onChange={(categoryId) => onPatch({ categoryId })}
          categories={categories}
          disabled={disabled}
        />
      </div>
      <div className="flex-1">
        <PublishedAtField form={form} onPatch={onPatch} disabled={disabled} isPublished={isPublished} />
      </div>
    </div>

    <MediaField
      label="Обложка новости"
      hint="Отображается в списках новостей и в начале статьи"
      value={form.cover}
      onChange={(cover) => onPatch({ cover })}
      disabled={disabled}
    />

    <BodyAndSeoFields
      form={form}
      onPatch={onPatch}
      disabled={disabled}
      bodyLabel="Текст новости (Markdown)"
    />
  </div>
)

/** Выбор рубрики: скрытые видны редактору с обозначением (задание 7.7 §6). */
const NewsCategorySelect = ({
  value,
  onChange,
  categories,
  disabled,
}: {
  value: string
  onChange: (value: string) => void
  categories: NewsCategoryRow[]
  disabled: boolean
}) => (
  <div className="flex flex-col gap-y-1.5">
    <Label size="small" weight="plus">
      Рубрика
    </Label>
    <Select
      value={value === "" ? "none" : value}
      onValueChange={(value) => onChange(value === "none" ? "" : value)}
      disabled={disabled}
      data-testid="news-category"
    >
      <Select.Trigger>
        <Select.Value />
      </Select.Trigger>
      <Select.Content>
        <Select.Item value="none">Без рубрики</Select.Item>
        {categories.map((category) => (
          <Select.Item key={category.id} value={category.id}>
            {category.is_visible ? category.title : `${category.title} (скрытая)`}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
    <Text size="xsmall" className="text-ui-fg-subtle">
      Скрытые рубрики не выводятся в публичном рубрикаторе, но их новости
      остаются доступны по прямым ссылкам
    </Text>
  </div>
)
