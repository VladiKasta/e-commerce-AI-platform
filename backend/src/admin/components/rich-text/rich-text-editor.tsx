import { useEditor, useEditorState, EditorContent } from "@tiptap/react"
import { Image } from "@tiptap/extension-image"
import { TableKit } from "@tiptap/extension-table/kit"
import { Markdown } from "@tiptap/markdown"
import { StarterKit } from "@tiptap/starter-kit"
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { Button, IconButton, Input, Label, Text, Textarea, toast } from "@medusajs/ui"

import { richTextExtensions } from "./extensions"

/**
 * RichTextEditor — общий переиспользуемый визуальный редактор rich text
 * для Medusa Admin (этап 7.6; используется контентом 7.7 и SEO этапа 8).
 *
 * Контракт:
 * - value: Markdown (единый формат хранения rich text — решение №47);
 * - onChange: обновленный Markdown (сериализация @tiptap/markdown);
 * - переключение визуальный режим ↔ исходный Markdown;
 * - ref: { focus(), insertImage(src, alt) } — вставка изображений
 *   медиа-компонентами после загрузки через штатный POST /admin/uploads;
 * - поддерживаемый диалект — extensions.ts (CommonMark-подмножество).
 *
 * UI — только @medusajs/ui и tailwind-классы Medusa Admin; сырой HTML,
 * iframe, скрипты и inline styles не используются.
 */

export interface RichTextEditorHandle {
  focus: () => void
  /** Вставка изображения в текущую позицию (после загрузки через Upload API). */
  insertImage: (src: string, alt?: string) => boolean
}

export interface RichTextEditorProps {
  /** Текущий Markdown (контролируемое значение). */
  value: string
  onChange: (markdown: string) => void
  label?: string
  placeholder?: string
  disabled?: boolean
  readOnly?: boolean
  error?: string
  /** Лимит длины Markdown: превышение показывается, значение не блокируется. */
  maxLength?: number
}

/** Стилизация контента ProseMirror: минимальная типографика tailwind-классами админки. */
const CONTENT_CLASS =
  "tiptap-rich-text min-h-[96px] px-3 py-2 focus:outline-none " +
  "[&_p]:mb-2 " +
  "[&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:text-lg [&_h2]:font-semibold " +
  "[&_h3]:mb-2 [&_h3]:mt-3 [&_h3]:text-base [&_h3]:font-semibold " +
  "[&_h4]:mb-2 [&_h4]:mt-3 [&_h4]:text-sm [&_h4]:font-semibold " +
  "[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 " +
  "[&_blockquote]:border-l-2 [&_blockquote]:border-ui-border-base [&_blockquote]:pl-3 [&_blockquote]:text-ui-fg-subtle " +
  "[&_pre]:rounded-md [&_pre]:bg-ui-bg-subtle [&_pre]:p-3 [&_code]:font-mono " +
  "[&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-ui-border-base [&_th]:bg-ui-bg-subtle [&_th]:p-2 " +
  "[&_td]:border [&_td]:border-ui-border-base [&_td]:p-2 [&_hr]:border-ui-border-base " +
  "[&_img]:max-w-full [&_img]:rounded-md"

/** Иконки инструментов (inline-SVG в стиле Medusa Admin — @medusajs/icons не входит в зависимости backend). */
const icon = (paths: ReactNode) => (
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
    {paths}
  </svg>
)
const UndoIcon = () => icon(<><path d="M7 5 4 8l3 3" /><path d="M4 8h8.5a4 4 0 0 1 0 8H8" /></>)
const RedoIcon = () => icon(<><path d="m13 5 3 3-3 3" /><path d="M16 8H7.5a4 4 0 0 0 0 8H12" /></>)
const BoldIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" width="14" height="14" aria-hidden="true">
    <path d="M5.5 4h4.8c2.2 0 3.7 1.1 3.7 3s-1.4 2.8-3.2 3c2 .2 3.7 1.3 3.7 3.3 0 2.2-1.8 3.7-4.5 3.7H5.5V4Zm2.3 5.1h2.2c1.2 0 1.9-.6 1.9-1.6S11.2 6 10 6H7.8v3.1Zm0 5h2.6c1.3 0 2.1-.6 2.1-1.7 0-1-.8-1.6-2.1-1.6H7.8v3.3Z" />
  </svg>
)
const ItalicIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" width="14" height="14" aria-hidden="true">
    <path d="M13.5 4h-6V5.7h2.2L7.8 14.3H5.5V16h6v-1.7H9.3l1.9-8.6h2.3V4Z" />
  </svg>
)
const StrikeIcon = () => icon(<><path d="M4 10h12" /><path d="M13.5 5.5c-.7-1.2-2-1.8-3.7-1.8C7.5 3.7 6 5 6 6.8c0 1.3.8 2.2 2.2 2.9m5.3 2.1c.3.5.5 1 .5 1.6 0 1.9-1.6 3.1-4 3.1-2 0-3.5-.8-4.2-2.2" /></>)
const BulletListIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" width="14" height="14" aria-hidden="true">
    <circle cx="4.5" cy="6" r="1.3" /><circle cx="4.5" cy="10" r="1.3" /><circle cx="4.5" cy="14" r="1.3" />
    <path d="M8 5h8v2H8V5Zm0 4h8v2H8V9Zm0 4h8v2H8v-2Z" />
  </svg>
)
const OrderedListIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" width="14" height="14" aria-hidden="true">
    <path d="M4.6 3.5c-.5.2-.8.6-.8 1.1h.9c0-.3.2-.4.4-.4s.4.1.4.3c0 .2-.1.3-.3.5l-1 .9c-.2.2-.3.4-.3.6v.5h2.3v-.7H5.1l.7-.6c.4-.3.5-.6.5-.9 0-.7-.5-1.1-1.2-1.1-.2 0-.4 0-.5.1ZM3.6 9.3c0 .4.2.7.7 1-.4.2-.6.5-.6.9 0 .7.6 1.2 1.6 1.2s1.5-.5 1.5-1.2c0-.4-.2-.7-.6-.9.5-.3.7-.6.7-1 0-.7-.7-1.2-1.6-1.2s-1.7.5-1.7 1.2Zm1.7 1.9c.4 0 .7.2.7.5s-.3.5-.7.5-.7-.2-.7-.5.3-.5.7-.5Zm0-1.6c.3 0 .5-.2.5-.4s-.2-.4-.5-.4-.5.2-.5.4.2.4.5.4ZM8.5 5h8v2h-8V5Zm0 4h8v2h-8V9Zm0 4h8v2h-8v-2Z" />
  </svg>
)
const QuoteIcon = () => icon(<><path d="M5 5v10" /><path d="M8.5 7H15M8.5 10h4" /></>)
const CodeIcon = () => icon(<><path d="m7 7-4 3 4 3m6-6 4 3-4 3" /></>)
const LinkIcon = () => icon(<><path d="M8.5 11.5 11.5 8.5" /><path d="M6.8 13.2a3.2 3.2 0 0 1 0-4.5l1.9-1.9a3.2 3.2 0 0 1 4.5 4.5l-.9.9" /><path d="M13.2 6.8a3.2 3.2 0 0 1 0 4.5l-1.9 1.9a3.2 3.2 0 0 1-4.5-4.5l.9-.9" /></>)
const TableIcon = () => icon(<><rect x="3.5" y="4.5" width="13" height="11" rx="1" /><path d="M3.5 8.5h13M8 8.5v7M3.5 12h13" /></>)
const HrIcon = () => icon(<path d="M4 10h12" />)
const SourceIcon = () => icon(<><path d="M4 5.5h12M4 10h9M4 14.5h6" /></>)

type Mode = "wysiwyg" | "source"

interface ToolbarButtonProps {
  label: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}

/** Кнопка-переключатель панели инструментов (IconButton без variant=secondary — стилизуем активность классом). */
const ToolbarButton = ({ label, active, disabled, onClick, children }: ToolbarButtonProps) => (
  <IconButton
    type="button"
    size="2xsmall"
    variant="transparent"
    className={active ? "bg-ui-bg-base-hover" : undefined}
    disabled={disabled}
    onClick={onClick}
    aria-label={label}
    aria-pressed={active === true}
  >
    {children}
  </IconButton>
)

const RichTextEditorComponent = forwardRef<RichTextEditorHandle, RichTextEditorProps>(
  (
    { value, onChange, label, placeholder, disabled = false, readOnly = false, error, maxLength },
    ref
  ) => {
    const [mode, setMode] = useState<Mode>("wysiwyg")
    const [linkDraft, setLinkDraft] = useState<string | null>(null)
    /** Последний Markdown, переданный наверх (защита от цикла обновлений). */
    const emittedRef = useRef(value)
    /** Подавляет onChange при программной синхронизации содержимого. */
    const syncingRef = useRef(false)

    const editor = useEditor({
      extensions: richTextExtensions(),
      content: value,
      contentType: "markdown",
      editable: !disabled && !readOnly,
      editorProps: {
        attributes: {
          class: CONTENT_CLASS,
          "data-testid": "rich-text-editor-content",
        },
      },
      onUpdate: ({ editor: current }) => {
        if (syncingRef.current) return
        const markdown = current.getMarkdown()
        emittedRef.current = markdown
        onChange(markdown)
      },
    })

    // Синхронизация внешнего value (загрузка другой записи / сброс формы).
    useEffect(() => {
      if (!editor || editor.isDestroyed) return
      if (value === emittedRef.current) return
      syncingRef.current = true
      editor.commands.setContent(value || "", { contentType: "markdown", emitUpdate: false })
      emittedRef.current = value
      syncingRef.current = false
    }, [editor, value])

    useEffect(() => {
      if (!editor || editor.isDestroyed) return
      editor.setEditable(!disabled && !readOnly)
    }, [editor, disabled, readOnly])

    const state = useEditorState({
      editor,
      selector: ({ editor: current }) => ({
        canUndo: current?.can().undo() ?? false,
        canRedo: current?.can().redo() ?? false,
        isBold: current?.isActive("bold") ?? false,
        isItalic: current?.isActive("italic") ?? false,
        isStrike: current?.isActive("strike") ?? false,
        isCode: current?.isActive("code") ?? false,
        isBulletList: current?.isActive("bulletList") ?? false,
        isOrderedList: current?.isActive("orderedList") ?? false,
        isQuote: current?.isActive("blockquote") ?? false,
        isLink: current?.isActive("link") ?? false,
        headingLevel: ([2, 3, 4] as const).find((level) => current?.isActive("heading", { level })),
        isEmpty: current?.isEmpty ?? false,
      }),
    })

    const disabledAll = disabled || readOnly
    const disabledEditor = disabledAll || mode === "source"

    const insertImage = useCallback(
      (src: string, alt?: string) => {
        if (!editor || editor.isDestroyed || !src) return false
        return editor.chain().focus().setImage({ src, alt: alt ?? "" }).run()
      },
      [editor]
    )

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          if (mode === "wysiwyg") editor?.commands.focus()
        },
        insertImage,
      }),
      [editor, insertImage, mode]
    )

    const applyLink = useCallback(() => {
      const href = (linkDraft ?? "").trim()
      setLinkDraft(null)
      if (!href || !editor) return
      // Те же правила, что у серверной валидации 7.5: http(s) или путь от корня.
      if (!/^https?:\/\//i.test(href) && !href.startsWith("/")) {
        toast.error("Ссылка должна быть http(s)-URL или путем от корня сайта (/…)")
        return
      }
      if (editor.isActive("link")) {
        editor.chain().focus().extendMarkRange("link").setLink({ href }).run()
      } else {
        editor.chain().focus().setLink({ href }).run()
      }
    }, [editor, linkDraft])

    const run = useCallback(
      (action: () => boolean | void) => {
        if (!editor || disabledEditor) return
        action()
      },
      [editor, disabledEditor]
    )

    const switchToWysiwyg = useCallback(() => {
      // Markdown из textarea разбирается тем же движком, что и при загрузке.
      setMode("wysiwyg")
      if (!editor || editor.isDestroyed) return
      // Правка в режиме исходника обновляет value и emittedRef синхронно,
      // поэтому сравнения value !== emittedRef недостаточно: визуальный
      // редактор держит ДОмодальное содержимое и без setContent показывал
      // бы устаревший текст (дефект найден приемкой 8.3). Сверяем фактический
      // Markdown редактора с value — расхождение всегда синхронизируется,
      // совпадение сохраняет документ (и курсор) нетронутым.
      if (editor.getMarkdown() !== value) {
        syncingRef.current = true
        editor.commands.setContent(value || "", { contentType: "markdown", emitUpdate: false })
        emittedRef.current = value
        syncingRef.current = false
      }
    }, [editor, value])

    const overLimit = maxLength !== undefined && value.length > maxLength

    return (
      <div className="flex flex-col gap-y-2" data-testid="rich-text-editor">
        {label && (
          <Label size="small" weight="plus">
            {label}
          </Label>
        )}

        <div
          className="flex flex-wrap items-center gap-1 rounded-lg border border-ui-border-base bg-ui-bg-subtle p-1"
          role="toolbar"
          aria-label="Форматирование"
        >
          <ToolbarButton
            label="Отменить"
            disabled={disabledEditor || !state.canUndo}
            onClick={() => run(() => editor?.chain().focus().undo().run())}
          >
            <UndoIcon />
          </ToolbarButton>
          <ToolbarButton
            label="Повторить"
            disabled={disabledEditor || !state.canRedo}
            onClick={() => run(() => editor?.chain().focus().redo().run())}
          >
            <RedoIcon />
          </ToolbarButton>
          <span className="mx-1 h-4 w-px bg-ui-border-base" aria-hidden="true" />
          {([2, 3, 4] as const).map((level) => (
            <ToolbarButton
              key={level}
              label={`Заголовок ${level}`}
              active={state.headingLevel === level}
              disabled={disabledEditor}
              onClick={() => run(() => editor?.chain().focus().toggleHeading({ level }).run())}
            >
              <span className="text-xs font-semibold">H{level}</span>
            </ToolbarButton>
          ))}
          <span className="mx-1 h-4 w-px bg-ui-border-base" aria-hidden="true" />
          <ToolbarButton
            label="Жирный"
            active={state.isBold}
            disabled={disabledEditor}
            onClick={() => run(() => editor?.chain().focus().toggleBold().run())}
          >
            <BoldIcon />
          </ToolbarButton>
          <ToolbarButton
            label="Курсив"
            active={state.isItalic}
            disabled={disabledEditor}
            onClick={() => run(() => editor?.chain().focus().toggleItalic().run())}
          >
            <ItalicIcon />
          </ToolbarButton>
          <ToolbarButton
            label="Зачеркнутый"
            active={state.isStrike}
            disabled={disabledEditor}
            onClick={() => run(() => editor?.chain().focus().toggleStrike().run())}
          >
            <StrikeIcon />
          </ToolbarButton>
          <ToolbarButton
            label="Код"
            active={state.isCode}
            disabled={disabledEditor}
            onClick={() => run(() => editor?.chain().focus().toggleCode().run())}
          >
            <CodeIcon />
          </ToolbarButton>
          <span className="mx-1 h-4 w-px bg-ui-border-base" aria-hidden="true" />
          <ToolbarButton
            label="Маркированный список"
            active={state.isBulletList}
            disabled={disabledEditor}
            onClick={() => run(() => editor?.chain().focus().toggleBulletList().run())}
          >
            <BulletListIcon />
          </ToolbarButton>
          <ToolbarButton
            label="Нумерованный список"
            active={state.isOrderedList}
            disabled={disabledEditor}
            onClick={() => run(() => editor?.chain().focus().toggleOrderedList().run())}
          >
            <OrderedListIcon />
          </ToolbarButton>
          <ToolbarButton
            label="Цитата"
            active={state.isQuote}
            disabled={disabledEditor}
            onClick={() => run(() => editor?.chain().focus().toggleBlockquote().run())}
          >
            <QuoteIcon />
          </ToolbarButton>
          <ToolbarButton
            label="Ссылка"
            active={state.isLink}
            disabled={disabledEditor}
            onClick={() =>
              run(() => setLinkDraft(editor?.getAttributes("link").href ?? ""))
            }
          >
            <LinkIcon />
          </ToolbarButton>
          <ToolbarButton
            label="Таблица"
            disabled={disabledEditor}
            onClick={() =>
              run(() =>
                editor
                  ?.chain()
                  .focus()
                  .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                  .run()
              )
            }
          >
            <TableIcon />
          </ToolbarButton>
          <ToolbarButton
            label="Разделитель"
            disabled={disabledEditor}
            onClick={() => run(() => editor?.chain().focus().setHorizontalRule().run())}
          >
            <HrIcon />
          </ToolbarButton>
          <span className="grow" />
          <Button
            type="button"
            size="small"
            variant={mode === "source" ? "secondary" : "transparent"}
            disabled={disabled}
            onClick={() => (mode === "wysiwyg" ? setMode("source") : switchToWysiwyg())}
          >
            <span className="flex items-center gap-x-1">
              <SourceIcon />
              Markdown
            </span>
          </Button>
        </div>

        {linkDraft !== null && (
          <div className="flex items-center gap-x-2 rounded-lg border border-ui-border-base bg-ui-bg-base p-2">
            <Input
              value={linkDraft}
              onChange={(event) => setLinkDraft(event.target.value)}
              placeholder="https://example.com или /path"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  applyLink()
                }
              }}
              data-testid="rich-text-link-input"
            />
            <Button type="button" size="small" variant="secondary" onClick={applyLink}>
              Применить
            </Button>
            <Button
              type="button"
              size="small"
              variant="danger"
              onClick={() => {
                run(() => editor?.chain().focus().extendMarkRange("link").unsetLink().run())
                setLinkDraft(null)
              }}
            >
              Убрать
            </Button>
          </div>
        )}

        <div className="relative rounded-lg border border-ui-border-base bg-ui-bg-base">
          {mode === "wysiwyg" ? (
            <>
              <EditorContent editor={editor} />
              {state.isEmpty && placeholder && !disabledAll && (
                <div className="pointer-events-none absolute left-3 top-2 text-ui-fg-subtle">
                  {placeholder}
                </div>
              )}
            </>
          ) : (
            <Textarea
              value={value}
              onChange={(event) => {
                emittedRef.current = event.target.value
                onChange(event.target.value)
              }}
              disabled={disabledAll}
              placeholder={placeholder}
              rows={Math.max(6, value.split("\n").length + 1)}
              className="font-mono"
              data-testid="rich-text-editor-source"
            />
          )}
        </div>

        {(error || overLimit) && (
          <Text size="xsmall" className="text-ui-fg-error">
            {error ?? `Превышен лимит длины: ${value.length} из ${maxLength}`}
          </Text>
        )}
        {maxLength !== undefined && !error && (
          <Text size="xsmall" className="text-ui-fg-subtle">
            {value.length} / {maxLength}
          </Text>
        )}
      </div>
    )
  }
)

RichTextEditorComponent.displayName = "RichTextEditor"

export const RichTextEditor = RichTextEditorComponent
