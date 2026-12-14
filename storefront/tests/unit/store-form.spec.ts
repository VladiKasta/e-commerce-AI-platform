import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { compileScript, parse } from 'vue/compiler-sfc'
import * as vue from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Component } from 'vue'
import type { FormField, StoreForm } from '#shared/types/forms'

// Compile the actual SFC using Vue's installed compiler; exercise its own handlers
// with Vue's renderer, without adding a DOM library or testing Vue internals.
const source = readFileSync(fileURLToPath(new URL('../../app/components/StoreForm.vue', import.meta.url)), 'utf8')
const { descriptor } = parse(source)
const script = compileScript(descriptor, { id: 'store-form-test', inlineTemplate: true })
const js = ts.transpileModule(script.content, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const definition = { data: vue.ref<{ form: StoreForm | null }>(), pending: vue.ref(false), error: vue.ref<unknown>(null), refresh: vi.fn() }
const sender = { data: vue.ref<unknown>(null), pending: vue.ref(false), submit: vi.fn(), reset: vi.fn() }
const identity = vue.ref(0)
const exports: { default?: Component } = {}
new Function('require', 'exports', js)((name: string) => {
  if (name === 'vue') return vue
  if (name.endsWith('/useForm')) return { useForm: () => definition }
  if (name.endsWith('/useFormSubmission')) return { useFormSubmission: () => sender }
  if (name.endsWith('/private-commerce')) return { useIdentityRevision: () => identity, privateError: (cause: Error) => ({ message: cause.message }) }
  throw new Error(`Unexpected SFC import: ${name}`)
}, exports)
const StoreForm = exports.default!
interface Node { type: string; props: Record<string, unknown>; children: Node[]; parent?: Node; text?: string }
const node = (type: string): Node => ({ type, props: {}, children: [] })
const renderer = vue.createRenderer<Node, Node>({
  createElement: node, createText: text => ({ ...node('#text'), text }), createComment: text => ({ ...node('#comment'), text }),
  setText: (el, text) => { el.text = text }, setElementText: (el, text) => { el.text = text; el.children = [] },
  patchProp: (el, key, _old, value) => { el.props[key] = value },
  insert: (el, parent, anchor) => { el.parent = parent; const at = anchor ? parent.children.indexOf(anchor) : -1; if (at < 0) parent.children.push(el); else parent.children.splice(at, 0, el) },
  remove: el => { if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1) },
  parentNode: el => el.parent ?? null, nextSibling: el => el.parent?.children[el.parent.children.indexOf(el) + 1] ?? null,
})
const fields: FormField[] = ['text', 'textarea', 'email', 'tel', 'number', 'select', 'radio', 'checkbox', 'rating', 'date', 'file'].map((type, order) => ({
  key: type, type: type as FormField['type'], order, label: type, required: true, hint: 'Hint',
  ...(['select', 'radio'].includes(type) ? { options: [{ value: 'a', label: 'Option A' }] } : {}),
  ...(type === 'file' ? { max_file_size_mb: 5, accepted_extensions: ['txt', 'jpg'] } : {}),
}))
const form: StoreForm = { slug: 'contact', title: 'Contact <script>', description: 'Description', success_message: 'Saved', fields, consent: { required: true, text: 'I agree', version: '1' } }
const descendants = (root: Node): Node[] => [root, ...root.children.flatMap(descendants)]
function mount(slug = 'contact', copies = 1) {
  const props = vue.reactive({ slug })
  const success = vi.fn(), error = vi.fn(), root = node('root')
  const app = renderer.createApp({ setup: () => () => vue.h('div', Array.from({ length: copies }, (_, key) => vue.h(StoreForm, { ...props, key, onSuccess: success, onError: error }))) })
  app.mount(root)
  const get = (name: string) => descendants(root).find(n => n.props.name === name)!
  const submit = () => (descendants(root).find(n => n.type === 'form')!.props.onSubmit as (e: unknown) => Promise<void>)({ preventDefault() {} })
  return { app, root, props, get, submit, success, error }
}
function change(input: Node, value: string, checked = false) {
  const handler = input.props.onInput ?? input.props.onChange
  ;(handler as (e: unknown) => void)({ target: { value, checked } })
}
beforeEach(() => {
  definition.data.value = { form: structuredClone(form) }; definition.pending.value = false; definition.error.value = null
  sender.data.value = null; sender.pending.value = false; sender.submit.mockReset(); sender.reset.mockReset()
  sender.reset.mockImplementation(() => { sender.data.value = null })
})
describe('StoreForm rendering and submission', () => {
  it('renders every field type, constraints, labels, accept, consent and SSR-safe unique IDs', () => {
    const one = mount('contact', 2)
    try {
      for (const field of fields) expect(one.get(field.type === 'radio' ? '' : field.key) || descendants(one.root).find(n => n.props.type === 'radio')).toBeTruthy()
      expect(one.get('number').props.step).toBe('any')
      expect(one.get('file').props.accept).toBe('.txt,.jpg')
      expect(one.get('file').props.multiple).toBeUndefined()
      expect(descendants(one.root).some(n => n.props.required && n.props.id?.toString().endsWith('-consent'))).toBe(true)
      const ids = descendants(one.root).filter(n => n.props.name === 'text').map(n => n.props.id)
      expect(new Set(ids).size).toBe(2)
    } finally { one.app.unmount() }
  })
  it('keeps zero/false, omits cleared optional numbers, sends File and consent, emits success', async () => {
    const m = mount()
    try {
      change(m.get('number'), '0'); change(m.get('checkbox'), '', false)
      change(m.get('text'), 'Hello'); change(m.get('date'), '2026-12-03')
      const file = new File(['hello'], 'answer.txt', { type: 'text/plain' })
      const validity = vi.fn()
      ;(m.get('file').props.onChange as (e: unknown) => void)({ target: { files: [file], setCustomValidity: validity } })
      const agree = descendants(m.root).find(n => n.props.id?.toString().endsWith('-consent'))!
      change(agree, '', true)
      sender.submit.mockImplementation(async (input: unknown) => { expect(input).toMatchObject({ values: { number: 0, checkbox: false, text: 'Hello', date: '2026-12-03', file }, consent: true }); sender.data.value = { success: true, message: 'Saved' }; return sender.data.value })
      await m.submit(); await vue.nextTick()
      expect(m.success).toHaveBeenCalledWith({ success: true, message: 'Saved' })
      expect(descendants(m.root).some(n => n.text === 'Saved')).toBe(true)
    } finally { m.app.unmount() }
  })
  it('rejects empty/oversize files locally and clears the error after a valid selection', async () => {
    const m = mount(), validity = vi.fn()
    try {
      const choose = (file: File) => (m.get('file').props.onChange as (e: unknown) => void)({ target: { files: [file], setCustomValidity: validity } })
      choose(new File([], 'empty.txt')); await vue.nextTick()
      expect(m.get('file').props['aria-invalid']).toBe(true)
      choose(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.txt')); await vue.nextTick()
      expect(validity).toHaveBeenLastCalledWith(expect.stringContaining('5 MiB'))
      choose(new File(['ok'], 'small.txt')); await vue.nextTick()
      expect(m.get('file').props['aria-invalid']).toBe(false)
    } finally { m.app.unmount() }
  })
  it('shows errors without clearing inputs and prevents duplicate pending submissions', async () => {
    const m = mount()
    try {
      change(m.get('text'), 'Keep me'); await vue.nextTick()
      sender.pending.value = true; await m.submit(); expect(sender.submit).not.toHaveBeenCalled()
      sender.pending.value = false; sender.submit.mockRejectedValue(new Error('Offline'))
      await m.submit(); await vue.nextTick()
      expect(m.error).toHaveBeenCalledWith({ message: 'Offline' })
      expect(m.get('text').props.value).toBe('Keep me')
      expect(descendants(m.root).some(n => n.text === 'Offline')).toBe(true)
    } finally { m.app.unmount() }
  })
  it('clears local personal values on slug/identity changes and ignores stale completion', async () => {
    const m = mount()
    try {
      change(m.get('text'), 'Private'); await vue.nextTick()
      let reject!: (error: Error) => void
      sender.submit.mockImplementation(() => new Promise((_resolve, fail) => { reject = fail }))
      const request = m.submit(); m.props.slug = 'other'; await vue.nextTick(); reject(new Error('Stale'))
      await request; await vue.nextTick()
      expect(m.error).not.toHaveBeenCalled(); expect(m.get('text').props.value).toBe('')
      change(m.get('text'), 'Private again'); identity.value++; await vue.nextTick()
      expect(m.get('text').props.value).toBe('')
    } finally { m.app.unmount() }
  })
  it('handles loading, missing definitions and load failures', async () => {
    definition.pending.value = true
    const m = mount()
    try {
      expect(descendants(m.root).some(n => n.text?.trim() === 'Загрузка формы…')).toBe(true)
      definition.pending.value = false; definition.data.value = { form: null }; await vue.nextTick()
      expect(descendants(m.root).some(n => n.text?.trim() === 'Форма недоступна.')).toBe(true)
      definition.error.value = new Error('Offline'); await vue.nextTick()
      expect(descendants(m.root).some(n => n.text?.trim() === 'Не удалось загрузить форму.')).toBe(true)
    } finally { m.app.unmount() }
  })
})
