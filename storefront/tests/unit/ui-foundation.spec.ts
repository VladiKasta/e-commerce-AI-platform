import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { compileScript, parse } from 'vue/compiler-sfc'
import * as vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import type { Component } from 'vue'
import { describe, expect, it } from 'vitest'

// Exercise the actual SFCs without adding a DOM/test dependency.
const route = vue.reactive({ fullPath: '/' })
const store = { storeName: vue.ref('Store <script>'), currency: vue.ref('rub'), region: vue.ref(null) }
function component(relative: string): Component {
  const source = readFileSync(fileURLToPath(new URL(`../../app/components/${relative}.vue`, import.meta.url)), 'utf8')
  const { descriptor } = parse(source)
  if (!descriptor.script && !descriptor.scriptSetup) return vue.defineComponent({ template: descriptor.template!.content })
  const script = compileScript(descriptor, { id: relative, inlineTemplate: true })
  const js = ts.transpileModule(script.content, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports: { default?: Component } = {}
  new Function('require', 'exports', 'useStore', js)((name: string) => {
    if (name === 'vue') return vue
    if (name === '~/components/account/CustomerIndicator.vue') return { __esModule: true, default: vue.defineComponent({ template: '<a href="/login">Войти</a>' }) }
    if (name === '~/components/cart/CartIndicator.vue') return { __esModule: true, default: vue.defineComponent({ template: '<a href="/cart">Корзина 0</a>' }) }
    if (name === '~/components/search/SearchField.vue') return { __esModule: true, default: vue.defineComponent({ template: '<form role="search" aria-label="Поиск товаров"></form>' }) }
    if (name.startsWith('~/components/layout/') && name.endsWith('.vue')) return { __esModule: true, default: component('layout/' + name.split('/').at(-1)!.slice(0, -4)) }
    if (name === '#app') return { useRoute: () => route }
    throw new Error(`Unexpected SFC import ${name}`)
  }, exports, () => store)
  return exports.default!
}
const components = {
  UiButton: component('ui/UiButton'), UiFeedback: component('ui/UiFeedback'), UiContainer: component('ui/UiContainer'),
  StoreNavigation: component('layout/StoreNavigation'), StoreMobileNavigation: component('layout/StoreMobileNavigation'),
  StoreHeader: component('layout/StoreHeader'), StoreFooter: component('layout/StoreFooter'),
}
const Link = vue.defineComponent({ props: ['to'], setup: (props, { slots }) => () => vue.h('a', { href: props.to }, slots.default?.()) })
async function html(view: Component, props: Record<string, unknown> = {}) {
  const app = vue.createSSRApp({ render: () => vue.h(view, props) })
  app.component('NuxtLink', Link)
  for (const [name, value] of Object.entries(components)) app.component(name, value)
  return await renderToString(app)
}
describe('UI Foundation public shell', () => {
  it('uses a native button and prevents pending or disabled actions', async () => {
    const busy = await html(components.UiButton, { pending: true })
    expect(busy).toContain('type="button"'); expect(busy).toContain('disabled'); expect(busy).toContain('aria-busy="true"')
    const idle = await html(components.UiButton)
    expect(idle).not.toContain('aria-busy'); expect(idle).not.toMatch(/<button[^>]*\sdisabled[\s>]/)
  })
  it('differentiates error alerts from informational status feedback', async () => {
    expect(await html(components.UiFeedback, { tone: 'error' })).toContain('role="alert"')
    expect(await html(components.UiFeedback, { tone: 'warning' })).toContain('role="status"')
  })
  it('keeps catalog access with an empty CMS menu, without dead private links or invented settings', async () => {
    const output = await html(components.StoreHeader)
    expect(output).toContain('href="/catalog"')
    expect(output).toContain('Store &lt;script&gt;')
    expect(output).not.toContain('<script>')
    expect(output).not.toMatch(/href="\/(?:account|search)"/)
    expect(output).not.toContain('<img')
    expect(output).toContain('href="/cart"')
    const footer = await html(components.StoreFooter)
    expect(footer).not.toContain('ИНН'); expect(footer).not.toContain('mailto:')
  })
  it('renders CMS child links and contacts with escaping and a separate mobile control target', async () => {
    const output = await html(components.StoreHeader, { navigation: { location: 'header', items: [{ url: '/delivery', label: 'Доставка', children: [{ url: '/payment', label: 'Оплата' }] }] } })
    expect(output).toContain('href="/delivery"'); expect(output).toContain('href="/payment"')
    expect(output).toContain('aria-expanded="false"')
    const target = output.match(/aria-controls="([^"]+)"/)?.[1]
    expect(target).toBeTruthy(); expect(output).toContain(`id="${target}"`)
    const footer = await html(components.StoreFooter, { settings: { contacts: { email: 'info@example.test' }, legal: { legalName: '<script>company</script>' } } })
    expect(footer).toContain('mailto:info@example.test'); expect(footer).toContain('&lt;script&gt;company&lt;/script&gt;')
  })
  it('reports CMS outages as failures while preserving the fallback catalog', async () => {
    const output = await html(components.StoreHeader, { navigationError: true })
    expect(output).toContain('Меню временно недоступно'); expect(output).toContain('href="/catalog"')
    expect(await html(components.StoreFooter, { unavailable: true })).toContain('Часть информации')
  })
})
