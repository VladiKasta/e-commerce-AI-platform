import { useEffect, useRef, useState } from "react"
import { Input, Label, Select, Switch, Text, Textarea } from "@medusajs/ui"

import { MediaField } from "../media/media-field"
import type { MediaValue } from "../media/media-field"
import { RichTextEditor } from "../rich-text/rich-text-editor"
import type { RichTextEditorHandle } from "../rich-text/rich-text-editor"
import { RichTextImageUploadButton } from "../media/rich-text-image-upload-button"
import type { CommerceSeoFormValue, SeoFormValue } from "../../lib/content-form-utils"
import { SEO_TEXT_LIMIT } from "../../lib/commerce-seo"

/**
 * SeoForm — переиспользуемая форма SEO-полей (этап 7.7; расширена 8.3).
 *
 * Значение — SeoFormValue; сериализация в JSON моделей (contentSeoSchema
 * 7.5) — seoFromForm/seoToForm (lib/content-form-utils.ts).
 *
 * Коммерческий режим (`commerce: true`, этап 8.3 — виджеты
 * товаров/категорий/коллекций, `metadata.seo` по контракту commerceSeo
 * 8.2): значение — CommerceSeoFormValue, дополнительно к общим полям:
 * - robots — ТРИ состояния (Select): «наследуется» (undefined — поле не
 *   пишется), явное «разрешено» (true), явное «запрещено» (false) —
 *   отсутствие ≠ false (docs/seo.md §9);
 * - секция «SEO-текст»: RichTextEditor (общий диалект 7.6, серверный
 *   лимит 20 000 символов) + расположение относительно содержимого
 *   (before/after, отсутствие = after).
 *
 * Контентные формы CMS (страницы/новости/настройки) используют базовый
 * режим без `commerce` — их поведение и отправляемые поля не изменились
 * (переключатели Switch, коммерческие поля не отправляются).
 *
 * Рекомендации по длинам (title ≤ 60, description ≤ 160) — подсказки со
 * счетчиком, НЕ ограничения: жесткие лимиты задает сервер (255/512).
 */

export type SeoFormProps =
  | {
      /** Базовый (контентный) режим — этап 7.7. */
      commerce?: false
      value: SeoFormValue
      onChange: (value: SeoFormValue) => void
      disabled?: boolean
    }
  | {
      /** Коммерческий режим — этап 8.3 (metadata.seo). */
      commerce: true
      value: CommerceSeoFormValue
      onChange: (value: CommerceSeoFormValue) => void
      disabled?: boolean
    }

const RECOMMENDED_TITLE = 60
const RECOMMENDED_DESCRIPTION = 160

const counterText = (length: number, recommended: number): string =>
  `${length} симв. (рекомендуется до ${recommended})`

/** Три состояния robots коммерческого контракта (undefined = наследуется). */
type RobotsChoice = "inherit" | "true" | "false"

const robotsToChoice = (value: boolean | undefined): RobotsChoice =>
  value === undefined ? "inherit" : value ? "true" : "false"

const choiceToRobots = (choice: RobotsChoice): boolean | undefined =>
  choice === "inherit" ? undefined : choice === "true"

const RobotsSelect = ({
  label,
  value,
  onChange,
  disabled,
  testId,
}: {
  label: string
  value: boolean | undefined
  onChange: (value: boolean | undefined) => void
  disabled: boolean
  testId: string
}) => (
  <div className="flex flex-col gap-y-1.5">
    <Label size="small" weight="plus">
      {label}
    </Label>
    <Select
      value={robotsToChoice(value)}
      onValueChange={(next) => onChange(choiceToRobots(next as RobotsChoice))}
      disabled={disabled}
      data-testid={testId}
    >
      <Select.Trigger>
        <Select.Value />
      </Select.Trigger>
      <Select.Content>
        <Select.Item value="inherit">Наследуется</Select.Item>
        <Select.Item value="true">Разрешено</Select.Item>
        <Select.Item value="false">Запрещено</Select.Item>
      </Select.Content>
    </Select>
    <Text size="xsmall" className="text-ui-fg-subtle">
      «Наследуется» — действует глобальное правило сайта; «Разрешено»/«Запрещено» —
      явное значение только для этой страницы
    </Text>
  </div>
)

/** Секция «SEO-текст» коммерческого режима: редактор + расположение. */
const SeoTextSection = ({
  value,
  patch,
  disabled,
}: {
  value: CommerceSeoFormValue
  patch: (part: Partial<CommerceSeoFormValue>) => void
  disabled: boolean
}) => {
  const editorRef = useRef<RichTextEditorHandle | null>(null)
  // Реф редактора заполняется после монтирования — перерисовка активирует
  // кнопку вставки изображений (паттерн material-forms 7.7).
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])

  return (
    <div className="flex flex-col gap-y-4" data-testid="seo-text-section">
      <div className="flex items-center justify-between">
        <Label size="small" weight="plus">
          SEO-текст
        </Label>
        <RichTextImageUploadButton
          editor={mounted ? editorRef.current : null}
          disabled={disabled}
        />
      </div>
      <RichTextEditor
        ref={editorRef}
        label="Текст для поисковой выдачи"
        value={value.seoText}
        onChange={(seoText) => patch({ seoText })}
        placeholder="Развёрнутое описание для поисковых систем…"
        disabled={disabled}
        maxLength={SEO_TEXT_LIMIT}
      />
      <div className="flex flex-col gap-y-1.5">
        <Label size="small" weight="plus">
          Расположение SEO-текста
        </Label>
        <Select
          value={value.seoTextPosition}
          onValueChange={(seoTextPosition) =>
            patch({ seoTextPosition: seoTextPosition as CommerceSeoFormValue["seoTextPosition"] })
          }
          disabled={disabled}
          data-testid="seo-text-position"
        >
          <Select.Trigger>
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            <Select.Item value="after">После основного содержимого</Select.Item>
            <Select.Item value="before">До основного содержимого</Select.Item>
          </Select.Content>
        </Select>
        <Text size="xsmall" className="text-ui-fg-subtle">
          Markdown, до {SEO_TEXT_LIMIT.toLocaleString("ru-RU")} символов (лимит сервера).
          Отображение на витрине — этапы 9–10.
        </Text>
      </div>
    </div>
  )
}

export const SeoForm = (props: SeoFormProps) => {
  // Коммерческий режим всегда получает CommerceSeoFormValue (надтип
  // SeoFormValue); onChange сохраняет дополнительные поля через spread —
  // сужение типов безопасно и локально.
  const value = props.value as CommerceSeoFormValue
  const onChange = props.onChange as (value: CommerceSeoFormValue) => void
  const disabled = props.disabled === true
  const commerce = props.commerce === true

  const patch = (part: Partial<CommerceSeoFormValue>): void => {
    onChange({ ...value, ...part })
  }

  return (
    <div className="flex flex-col gap-y-4" data-testid="seo-form">
      <div className="flex flex-col gap-y-1.5">
        <Label size="small" weight="plus">
          Meta title
        </Label>
        <Input
          value={value.metaTitle}
          onChange={(event) => patch({ metaTitle: event.target.value })}
          placeholder="Заголовок для поисковой выдачи"
          disabled={disabled}
          data-testid="seo-meta-title"
        />
        <Text size="xsmall" className="text-ui-fg-subtle">
          {counterText(value.metaTitle.length, RECOMMENDED_TITLE)}
        </Text>
      </div>

      <div className="flex flex-col gap-y-1.5">
        <Label size="small" weight="plus">
          Meta description
        </Label>
        <Textarea
          value={value.metaDescription}
          onChange={(event) => patch({ metaDescription: event.target.value })}
          placeholder="Описание для сниппета поисковой выдачи"
          disabled={disabled}
          data-testid="seo-meta-description"
        />
        <Text size="xsmall" className="text-ui-fg-subtle">
          {counterText(value.metaDescription.length, RECOMMENDED_DESCRIPTION)}
        </Text>
      </div>

      <div className="flex flex-col gap-y-1.5">
        <Label size="small" weight="plus">
          Заголовок H1
        </Label>
        <Input
          value={value.h1}
          onChange={(event) => patch({ h1: event.target.value })}
          placeholder="Пользовательский H1 (по умолчанию — название материала)"
          disabled={disabled}
          data-testid="seo-h1"
        />
        <Text size="xsmall" className="text-ui-fg-subtle">
          Пустое поле — витрина выведет название материала
        </Text>
      </div>

      <div className="flex flex-col gap-y-1.5">
        <Label size="small" weight="plus">
          Canonical URL
        </Label>
        <Input
          value={value.canonicalUrl}
          onChange={(event) => patch({ canonicalUrl: event.target.value })}
          placeholder="https://… или /путь от корня сайта"
          disabled={disabled}
          data-testid="seo-canonical-url"
        />
      </div>

      {commerce ? (
        <div className="flex flex-col gap-y-4">
          <RobotsSelect
            label="Индексация поисковиками"
            value={value.robotsIndex}
            onChange={(robotsIndex) => patch({ robotsIndex })}
            disabled={disabled}
            testId="seo-robots-index"
          />
          <RobotsSelect
            label="Переход по ссылкам"
            value={value.robotsFollow}
            onChange={(robotsFollow) => patch({ robotsFollow })}
            disabled={disabled}
            testId="seo-robots-follow"
          />
        </div>
      ) : (
        <div className="flex flex-col gap-y-2">
          <div className="flex items-center gap-x-3">
            <Switch
              checked={value.robotsIndex === true}
              onCheckedChange={(checked) => patch({ robotsIndex: checked })}
              disabled={disabled}
              data-testid="seo-robots-index"
            />
            <Text size="small">Разрешена индексация поисковиками</Text>
          </div>
          <div className="flex items-center gap-x-3">
            <Switch
              checked={value.robotsFollow === true}
              onCheckedChange={(checked) => patch({ robotsFollow: checked })}
              disabled={disabled}
              data-testid="seo-robots-follow"
            />
            <Text size="small">Переход по ссылкам разрешен</Text>
          </div>
        </div>
      )}

      <MediaField
        label="OG-изображение"
        hint="Картинка для соцсетей и мессенджеров (Open Graph)"
        value={value.og satisfies MediaValue | null}
        onChange={(media) => patch({ og: media })}
        disabled={disabled}
      />

      {commerce && <SeoTextSection value={value} patch={patch} disabled={disabled} />}
    </div>
  )
}
