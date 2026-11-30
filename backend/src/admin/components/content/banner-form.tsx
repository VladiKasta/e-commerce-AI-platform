import type { ChangeEvent } from "react"
import { Input, Label, Select, Switch, Text, Textarea } from "@medusajs/ui"

import { MediaField } from "../media/media-field"
import { SlugField } from "./slug-field"
import { FormField } from "./material-forms"
import {
  BANNER_STATE_LABELS,
  computeBannerState,
  localInputToUtc,
  localTimeZoneLabel,
} from "../../lib/content-form-utils"
import type { BannerFormState } from "../../lib/content-form-utils"
import { BANNER_PLACEMENTS } from "../../lib/content-api"

/**
 * Общие поля формы баннера (этап 7.7): создание и редактирование.
 * Расписание — локальное время формы, сохраняется в UTC (часовой пояс
 * показан); вычисляемое состояние — представление, не поле БД.
 */

export interface BannerFieldsProps {
  form: BannerFormState
  onPatch: (patch: Partial<BannerFormState>) => void
  suggestSlugFrom?: string | null
  disabled?: boolean
}

export const BannerFormFields = ({
  form,
  onPatch,
  suggestSlugFrom,
  disabled = false,
}: BannerFieldsProps) => {
  const state = computeBannerState({
    is_active: form.isActive,
    starts_at: localInputToUtc(form.startsAt),
    ends_at: localInputToUtc(form.endsAt),
  })

  return (
    <div className="flex flex-col gap-y-6">
      <FormField label="Название" hint="Подпись баннера в админке; необязательно">
        <Input
          value={form.title}
          onChange={(event: ChangeEvent<HTMLInputElement>) => onPatch({ title: event.target.value })}
          placeholder="Например: Черная пятница"
          disabled={disabled}
          data-testid="banner-title"
        />
      </FormField>

      <SlugField
        value={form.slug}
        onChange={(slug) => onPatch({ slug })}
        suggestFrom={suggestSlugFrom ?? null}
        disabled={disabled}
      />

      <MediaField
        label="Изображение (desktop)"
        hint="Обязательное основное изображение баннера"
        value={form.image}
        onChange={(image) => onPatch({ image })}
        disabled={disabled}
      />

      <MediaField
        label="Мобильное изображение"
        hint="Необязательно; показывается витриной на мобильных устройствах"
        value={form.mobileImage}
        onChange={(mobileImage) => onPatch({ mobileImage })}
        disabled={disabled}
      />

      <FormField label="Текст на баннере" hint="Необязательный текст поверх изображения">
        <Textarea
          value={form.text}
          onChange={(event) => onPatch({ text: event.target.value })}
          disabled={disabled}
          data-testid="banner-text"
        />
      </FormField>

      <div className="flex flex-col gap-y-6 md:flex-row md:gap-x-6">
        <div className="flex-1">
          <FormField label="Ссылка" hint="Куда ведет баннер: /путь или https://…">
            <Input
              value={form.linkUrl}
              onChange={(event: ChangeEvent<HTMLInputElement>) => onPatch({ linkUrl: event.target.value })}
              placeholder="/catalog"
              disabled={disabled}
              data-testid="banner-link-url"
            />
          </FormField>
        </div>
        <div className="flex-1">
          <FormField label="Подпись кнопки" hint="Необязательный текст кнопки">
            <Input
              value={form.linkLabel}
              onChange={(event: ChangeEvent<HTMLInputElement>) => onPatch({ linkLabel: event.target.value })}
              placeholder="Перейти"
              disabled={disabled}
            />
          </FormField>
        </div>
      </div>

      <div className="flex flex-col gap-y-6 md:flex-row md:gap-x-6">
        <div className="flex-1">
          <FormField label="Слот размещения" hint="Закрытый перечень слотов витрины">
            <Select
              value={form.placement}
              onValueChange={(value) => onPatch({ placement: value })}
              disabled={disabled}
              data-testid="banner-placement"
            >
              <Select.Trigger>
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                {BANNER_PLACEMENTS.map((value) => (
                  <Select.Item key={value} value={value}>
                    {value}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
          </FormField>
        </div>
        <div className="flex-1">
          <FormField label="Порядок" hint="Чем меньше число, тем выше в слоте">
            <Input
              type="number"
              value={form.sortOrder}
              onChange={(event: ChangeEvent<HTMLInputElement>) => onPatch({ sortOrder: event.target.value })}
              disabled={disabled}
            />
          </FormField>
        </div>
      </div>

      <div className="flex flex-col gap-y-6 rounded-lg border border-ui-border-base p-4">
        <Label size="small" weight="plus">
          Расписание показа (необязательно)
        </Label>
        <div className="flex flex-col gap-y-6 md:flex-row md:gap-x-6">
          <div className="flex-1">
            <FormField label="Начало показа">
              <Input
                type="datetime-local"
                value={form.startsAt}
                onChange={(event: ChangeEvent<HTMLInputElement>) => onPatch({ startsAt: event.target.value })}
                disabled={disabled}
                data-testid="banner-starts-at"
              />
            </FormField>
          </div>
          <div className="flex-1">
            <FormField label="Окончание показа">
              <Input
                type="datetime-local"
                value={form.endsAt}
                onChange={(event: ChangeEvent<HTMLInputElement>) => onPatch({ endsAt: event.target.value })}
                disabled={disabled}
                data-testid="banner-ends-at"
              />
            </FormField>
          </div>
        </div>
        <Text size="xsmall" className="text-ui-fg-subtle">
          Границы включительны, сохраняются в UTC. Часовой пояс: {localTimeZoneLabel()}.
          Без расписания баннер показывается всегда (пока включен).
        </Text>
      </div>

      <div className="flex flex-col gap-y-2 rounded-lg border border-ui-border-base p-4">
        <div className="flex items-center justify-between">
          <Label size="small" weight="plus">
            Баннер включен
          </Label>
          <Switch
            checked={form.isActive}
            onCheckedChange={(checked) => onPatch({ isActive: checked })}
            disabled={disabled}
            data-testid="banner-is-active"
          />
        </div>
        <Text size="xsmall" className="text-ui-fg-subtle">
          Текущее состояние: {BANNER_STATE_LABELS[state]} — вычисляется из
          включенности и расписания (не хранится в БД)
        </Text>
      </div>
    </div>
  )
}
