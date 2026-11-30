import { Input, Label, Switch, Text, Textarea } from "@medusajs/ui"
import type { ChangeEvent } from "react"

import { MediaField } from "../media/media-field"
import type { MediaValue } from "../media/media-field"
import type { SeoFormValue } from "../../lib/content-form-utils"

/**
 * SeoForm — переиспользуемая форма SEO-полей контента (этап 7.7).
 *
 * Значение — SeoFormValue; сериализация в JSON моделей (contentSeoSchema
 * 7.5) — seoFromForm/seoToForm (lib/content-form-utils.ts), так что
 * компонент пригоден для переиспользования виджетами товаров/категорий/
 * коллекций этапа 8 (metadata.seo того же формата).
 *
 * Рекомендации по длинам (title ≤ 60, description ≤ 160) — подсказки со
 * счетчиком, НЕ ограничения: жесткие лимиты задает сервер (255/512).
 */

export interface SeoFormProps {
  value: SeoFormValue
  onChange: (value: SeoFormValue) => void
  disabled?: boolean
}

const RECOMMENDED_TITLE = 60
const RECOMMENDED_DESCRIPTION = 160

const counterText = (length: number, recommended: number): string =>
  `${length} симв. (рекомендуется до ${recommended})`

export const SeoForm = ({ value, onChange, disabled = false }: SeoFormProps) => {
  const patch = (part: Partial<SeoFormValue>): void => {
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
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            patch({ metaTitle: event.target.value })
          }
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
          onChange={(event: ChangeEvent<HTMLInputElement>) => patch({ h1: event.target.value })}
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
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            patch({ canonicalUrl: event.target.value })
          }
          placeholder="https://… или /путь от корня сайта"
          disabled={disabled}
          data-testid="seo-canonical-url"
        />
      </div>

      <div className="flex flex-col gap-y-2">
        <div className="flex items-center gap-x-3">
          <Switch
            checked={value.robotsIndex}
            onCheckedChange={(checked) => patch({ robotsIndex: checked })}
            disabled={disabled}
            data-testid="seo-robots-index"
          />
          <Text size="small">Разрешена индексация поисковиками</Text>
        </div>
        <div className="flex items-center gap-x-3">
          <Switch
            checked={value.robotsFollow}
            onCheckedChange={(checked) => patch({ robotsFollow: checked })}
            disabled={disabled}
            data-testid="seo-robots-follow"
          />
          <Text size="small">Переход по ссылкам разрешен</Text>
        </div>
      </div>

      <MediaField
        label="OG-изображение"
        hint="Картинка для соцсетей и мессенджеров (Open Graph)"
        value={value.og satisfies MediaValue | null}
        onChange={(media) => patch({ og: media })}
        disabled={disabled}
      />
    </div>
  )
}
