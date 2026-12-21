import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { compileScript, parse } from 'vue/compiler-sfc'
import * as vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import type { Component } from 'vue'
import { describe, expect, it } from 'vitest'
import * as catalogPresentation from '../../app/utils/catalog-presentation'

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
  new Function('require', 'exports', 'useStore', 'ref', 'watch', js)((name: string) => {
    if (name === './CatalogRangeFields.vue') return { __esModule: true, default: component('catalog/CatalogRangeFields') }
    if (name === 'vue') return vue
    if (name === '~/utils/catalog-presentation') return catalogPresentation
    if (name === '~/components/account/CustomerIndicator.vue') return { __esModule: true, default: vue.defineComponent({ template: '<a href="/login">Войти</a>' }) }
    if (name === '~/components/cart/CartIndicator.vue') return { __esModule: true, default: vue.defineComponent({ template: '<a href="/cart">Корзина 0</a>' }) }
    if (name === '~/components/search/SearchField.vue') return { __esModule: true, default: vue.defineComponent({ template: '<form role="search" aria-label="Поиск товаров"></form>' }) }
    if (name.startsWith('~/components/layout/') && name.endsWith('.vue')) return { __esModule: true, default: component('layout/' + name.split('/').at(-1)!.slice(0, -4)) }
    if (name === '#app') return { useRoute: () => route }
    throw new Error(`Unexpected SFC import ${name}`)
  }, exports, () => store, vue.ref, vue.watch)
  return exports.default!
}
const components = {
  ProductCard: component('ProductCard'), UiProductSkeleton: component('ui/UiProductSkeleton'), CatalogFilters: component('catalog/CatalogFilters'),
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

describe('visual polish rendered components', () => {
  it.each(['checkbox', 'radio', 'select', 'boolean', 'color'])('hides empty and unavailable %s groups but keeps selected zero-count options', async type => {
    const output = await html(components.CatalogFilters, {
      currency: 'rub', query: { filter: { selected: ['Y'] } },
      facets: [
        { code: 'empty', label: 'Пустая группа', type, options: [] },
        { code: 'unavailable', label: 'Недоступная группа', type, options: [{ value: 'Y', label: 'Да', count: 0 }] },
        { code: 'available', label: 'Доступная группа', type, options: [{ value: 'Y', label: 'Да', count: 2 }] },
        { code: 'selected', label: 'Выбранная группа', type, options: [{ value: 'Y', label: 'Да', count: 0 }] },
        { code: 'rating', label: 'Диапазон рейтинга', type: 'range', min: 1, max: 5, unit: '' },
      ],
    })
    expect(output).not.toContain('Пустая группа')
    expect(output).not.toContain('Недоступная группа')
    expect(output).toContain('Доступная группа')
    expect(output).toContain('Выбранная группа')
    expect(output).toContain('Диапазон рейтинга')
    expect(output.match(/type="number"/g)).toHaveLength(4)
    expect(output).toContain('Цена · RUB')
    expect(output).toContain('Наличие')
  })
  it('keeps long filter labels and large counts in separate accessible cells', async () => {
    const output = await html(components.CatalogFilters, {
      currency: 'rub', query: { filter: { size: ['long'] } },
      facets: [{ code: 'size', type: 'checkbox', label: 'Длинное название характеристики',
        options: [{ value: 'long', label: 'Очень длинное значение & размер', count: 1000000 },
          { value: 'empty', label: 'Нет доступных товаров', count: 0 }] }]
    })
    expect(output).toContain('store-filter-option')
    expect(output).toContain('Очень длинное значение &amp; размер</span>')
    expect(output).toContain('class="store-filter-count">(1000000)</span>')
    expect(output).toMatch(/type="checkbox"[^>]*checked/)
    expect(output).toMatch(/type="checkbox"[^>]*disabled/)
  })
  it('preserves product links, escaped titles and the reserved image region', async () => {
    const output = await html(components.ProductCard, {
      product: { title: '<длинное название>', handle: 'sample', thumbnail: '/image.jpg' },
      priceText: '1 234 567 ₽'
    })
    expect(output).toContain('href="/product/sample"')
    expect(output).toContain('&lt;длинное название&gt;')
    expect(output).toContain('aspect-square')
    expect(output).toContain('loading="lazy"')
    expect(output).toContain('mt-auto')
    expect(output).toContain('1 234 567 ₽')
  })
  it('announces one loading status and hides placeholder content from assistive tools', async () => {
    const output = await html(components.UiProductSkeleton, { count: 3 })
    expect((output.match(/aria-hidden="true"/g) ?? []).length).toBe(3)
    expect(output).toContain('role="status"')
    expect(output).toContain('aria-busy="true"')
    expect(output).toContain('min-h-28')
  })
})
