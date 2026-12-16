// Test fixture only. No databases, external services, credentials or email.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
const content = new URL('../../../content/', import.meta.url)
const load = name => readFile(new URL(name, content), 'utf8').then(JSON.parse)
const requests = []
const searchRequests = []
const writes = []
const customers = new Map()
const identities = new Map()
let cartCreated = false
let cartItems = []
let promoCodes = []
let contact = { email: null, shipping_address: null, billing_address: null }
let shippingMethod = null
let mode = 'normal'
let visualDelay = 0
const product = { id: 'prod_fixture', handle: 'fixture-product', title: 'Товар Foundation', description: 'Проверка SSR', images: [], thumbnail: null, options: [], variants: [{ id: 'variant_fixture', title: 'Основной', manage_inventory: false, calculated_price: { calculated_amount: 1200, currency_code: 'rub' } }] }
const page = { slug: 'about', title: 'О магазине Foundation', template: 'default', body: '## SSR Foundation\n\n**Безопасный контент**', formSlugs: ['contact'], seo: { metaTitle: 'Индивидуальный заголовок', metaDescription: 'SSR description' }, publishedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' }
const form = { slug: 'contact', title: 'Обратная связь', description: 'Fixture', success_message: 'Готово', consent: { required: true, text: 'Согласие fixture', version: '1' }, fields: [{ key: 'name', type: 'text', label: 'Ваше имя', order: 0, required: true }] }
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('access-control-allow-origin', 'http://127.0.0.1:19306')
  res.setHeader('access-control-allow-headers', 'x-publishable-api-key,content-type')
  res.setHeader('access-control-allow-methods', 'GET,OPTIONS')
  const url = new URL(req.url, 'http://127.0.0.1:19096')
  const send = (status, data) => {
    if (mode === 'visual-stress' && data?.facets) {
      data.facets = data.facets.map(facet => facet.code === 'size' ? {
        ...facet, label: 'Очень длинное название характеристики с несколькими словами',
        options: facet.options.map((option, i) => ({ ...option,
          label: i ? 'ЗначениеБезПробеловДляПроверкиПереносаТекста' : 'Очень длинное значение характеристики с переносом на несколько строк',
          count: i ? 1000000 : 123456789 }))
      } : facet)
      data.products = data.products.map((item, i) => ({ ...item,
        title: i % 2 ? 'Короткое название' : 'Очень длинное название товара с дополнительным описанием материала и размера',
        price: { ...item.price, amount: i % 2 ? 1200 : 12345678 }
      }))
    }
    res.statusCode = status; res.end(JSON.stringify(data)) }
  if (req.method === 'OPTIONS') return send(204, null)
  // Control route belongs only to this fixture, not Nuxt or the shipped API.
  if (url.pathname === '/__fixture' && req.method === 'POST') {
    let body = ''; for await (const chunk of req) body += chunk
    const input = JSON.parse(body); mode = ['visual-stress','normal','empty','unavailable','home-empty','home-unavailable','banner-unavailable','products-unavailable','products-empty','home-updated','catalog-unavailable','catalog-empty','product-unavailable','reviews-unavailable','cart-unavailable','review-forbidden','reviews-empty','search-unavailable','search-empty','suggestions-unavailable','catalog-window','shipping-unavailable','shipping-empty'].includes(input.mode) ? input.mode : 'normal'
    visualDelay = Math.min(3000, Math.max(0, Number(input.delayMs) || 0))
    requests.length = 0
    searchRequests.length = 0
    writes.length = 0
    if (!input.preserveCart) { cartCreated = false; cartItems = []; promoCodes = []; contact = { email: null, shipping_address: null, billing_address: null }; shippingMethod = null }
    return send(200, { mode })
  }
  if (url.pathname === '/__fixture' && req.method === 'GET') return send(200, { mode, requests, writes, searchRequests })
  // UI auth fixture only; no real credentials or emails, no forwarding.
  if (req.method === 'POST' && (url.pathname.startsWith('/auth/customer/') || url.pathname === '/store/customers' || url.pathname.endsWith('/customer'))) {
    let raw = ''; for await (const chunk of req) raw += chunk
    const data = raw ? JSON.parse(raw) : {}
    writes.push({ path: url.pathname, method: req.method })
    if (url.pathname.endsWith('/reset-password')) return send(201, { success: true })
    if (url.pathname.endsWith('/update')) return send(401, {})
    if (url.pathname.endsWith('/customer')) return send(200, { cart: {} })
    if (url.pathname === '/store/customers') {
      const token = req.headers.authorization?.slice(7)
      customers.set(token, { id: 'cus_' + customers.size, email: data.email, first_name: data.first_name, last_name: data.last_name, addresses: [] })
      return send(200, { customer: customers.get(token) })
    }
    if (url.pathname.endsWith('/register')) {
      if (identities.has(data.email)) return send(422, {})
      identities.set(data.email, { password: data.password, token: 'fixture-user-' + identities.size })
    }
    const identity = identities.get(data.email)
    return identity?.password === data.password ? send(200, { token: identity.token }) : send(401, {})
  }
  // Only in-memory fake commerce writes, never forwarded to any real backend.
  const cart = () => {
    const subtotal = cartItems.reduce((sum, item) => sum + item.unit_price * item.quantity, 0)
    const discount = promoCodes.length ? subtotal / 10 : 0
    return { id: 'cart_fixture_private', currency_code: 'rub', region_id: 'reg_fixture', subtotal, discount_total: discount, tax_total: 0, shipping_total: shippingMethod?.amount ?? 0, total: subtotal - discount + (shippingMethod?.amount ?? 0), email: contact.email, items: cartItems.map(item => ({ ...item, subtotal: item.unit_price * item.quantity, total: item.unit_price * item.quantity * (promoCodes.length ? 0.9 : 1) })), shipping_address: contact.shipping_address, billing_address: contact.billing_address, promotions: promoCodes.map(code => ({ code, is_automatic: false })), shipping_methods: shippingMethod ? [shippingMethod] : [] }
  }
  const shippingWrite = req.method === 'POST' && ['/store/carts/cart_fixture_private', '/store/carts/cart_fixture_private/shipping-methods', '/store/shipping-options/ship_express/calculate'].includes(url.pathname)
  const cartWrite = /^\/store\/carts(?:\/cart_fixture_private\/(?:line-items(?:\/[^/]+)?|promotions))?$/.test(url.pathname)
  if (shippingWrite || (['POST','DELETE'].includes(req.method) && cartWrite) || (req.method === 'POST' && ['/store/products/prod_fixture/reviews', '/store/products/prod_multi/reviews'].includes(url.pathname))) {
    let raw = ''; for await (const chunk of req) raw += chunk
    const data = raw ? JSON.parse(raw) : {}
    writes.push({ path: url.pathname, data, method: req.method })
    if (mode === 'cart-unavailable' && url.pathname.includes('/carts')) return send(503, { message: 'Fixture cart error' })
    if (url.pathname === '/store/carts/cart_fixture_private') { contact = { ...contact, ...data }; return send(200, { cart: cart() }) }
    if (url.pathname.endsWith('/shipping-methods')) {
      if (mode === 'shipping-unavailable') return send(503, {})
      shippingMethod = { id: 'method_fixture', shipping_option_id: data.option_id, name: data.option_id === 'ship_express' ? 'Экспресс' : 'Курьер', amount: data.option_id === 'ship_express' ? 500 : 250 }
      return send(200, { cart: cart() })
    }
    if (url.pathname.endsWith('/calculate')) return send(200, { shipping_option: { id: 'ship_express', name: 'Экспресс', amount: 500 } })
    if (url.pathname === '/store/carts') { cartCreated = true; return send(200, { cart: cart() }) }
    if (url.pathname.endsWith('/promotions')) { promoCodes = req.method === 'DELETE' ? promoCodes.filter(code => !data.promo_codes.includes(code)) : [...new Set([...promoCodes, ...data.promo_codes.filter(code => code === 'DEMO10')])]; return send(200, { cart: cart() }) }
    if (url.pathname.includes('/line-items')) {
      if (data.quantity > 5) return send(400, { message: 'Insufficient inventory' })
      const lineId = url.pathname.split('/line-items/')[1]
      if (req.method === 'DELETE') cartItems = cartItems.filter(item => item.id !== lineId)
      else if (lineId) { const item = cartItems.find(item => item.id === lineId); if (!item) return send(404, {}); item.quantity = data.quantity }
      else { const item = cartItems.find(item => item.variant_id === data.variant_id); if (item) item.quantity += data.quantity; else cartItems.push({ id: 'item_fixture_' + cartItems.length, product_id: data.variant_id === 'variant_fixture' ? 'prod_fixture' : 'prod_multi', variant_id: data.variant_id, quantity: data.quantity, title: 'Товар Foundation', unit_price: 1200, thumbnail: null }) }
      return send(200, { cart: cart() })
    }
    if (mode === 'review-forbidden') return send(403, { message: 'Purchase required' })
    if (req.headers.authorization !== 'Bearer fixture-customer-token') return send(401, {})
    return send(202, { review: { id: 'review_pending_fixture', status: 'pending' } })
  }
  if (req.method !== 'GET') return send(405, { message: 'Fixture route unavailable' })
  requests.push(url.pathname)
  try {
    const p = url.pathname
    if (p === '/store/shipping-options') {
      if (mode === 'shipping-unavailable') return send(503, {})
      return send(200, { shipping_options: mode === 'shipping-empty' ? [] : [{ id: 'ship_courier', name: 'Курьер', price_type: 'flat', amount: 250 }, { id: 'ship_express', name: 'Экспресс', price_type: 'calculated', amount: 0 }] })
    }
    if (p === '/store/carts/cart_fixture_private') return cartCreated ? send(200, { cart: cart() }) : send(404, {})
    if (p === '/store/customers/me') {
      const customer = customers.get(req.headers.authorization?.slice(7))
      return customer ? send(200, { customer }) : req.headers.authorization === 'Bearer fixture-customer-token' ? send(200, { customer: { id: 'cus_fixture', email: 'fixture@example.test', first_name: 'Fixture', addresses: [] } }) : send(401, {})
    }
    if (/^\/store\/products\/[^/]+\/reviews$/.test(p)) {
      if (mode === 'reviews-unavailable') return send(503, {})
      const limit = Number(url.searchParams.get('limit') ?? 20), offset = Number(url.searchParams.get('offset') ?? 0)
      const count = mode === 'reviews-empty' ? 0 : 21
      return send(200, { reviews: Array.from({ length: Math.max(0, Math.min(limit, count - offset)) }, (_, n) => ({ id: 'review_' + (offset + n), rating: 4, title: 'Отзыв ' + (offset + n + 1), body: 'Текст покупателя <script>attack()</script>', store_reply: 'Спасибо за отзыв!', verified_purchase: true, published_at: '2026-12-01T00:00:00Z' })), count, limit, offset, stats: { count, average: count ? 4 : 0, distribution: { '1': 0, '2': 0, '3': 0, '4': count, '5': 0 } } })
    }
    if (/^\/store\/products\/[^/]+\/seo$/.test(p)) return send(200, { seo: { metaTitle: 'Товар SEO Foundation', metaDescription: 'Описание SEO товара', seoText: '**SEO товара**' } })
    if (p === '/store/product-categories') return send(200, { product_categories: [{ id: 'pcat_fixture', name: 'Футболки', handle: 't-shirts' }], count: 1, limit: 50, offset: 0 })
    if (p === '/store/collections') return send(200, { collections: [{ id: 'pcol_fixture', title: 'Лето', handle: 'summer' }], count: 1, limit: 50, offset: 0 })
    if (/^\/store\/(product-categories|collections)\/[^/]+\/seo$/.test(p)) return send(200, { seo: { metaTitle: 'Категория SEO Foundation', h1: 'Категория Foundation', seoText: '**SEO текст категории**' } })
    if (p === '/store/search/suggestions') {
      const q = url.searchParams.get('q') ?? ''
      searchRequests.push({ path: p, q })
      if (mode === 'suggestions-unavailable' || mode === 'search-unavailable') return send(503, {})
      // Deliberately return an older slow request after a newer one, to exercise cancellation.
      if (q === 'slow') await new Promise(resolve => setTimeout(resolve, 600))
      return send(200, { suggestions: q && q !== 'missing' ? [{ text: q + ' — Товар Foundation', product_id: 'prod_fixture', handle: 'fixture-product', sku: 'FIXTURE' }] : [] })
    }
    if (p === '/store/catalog' || p === '/store/search') {
      if (visualDelay) await new Promise(resolve => setTimeout(resolve, visualDelay))
      if (p === '/store/search') searchRequests.push({ path: p, q: url.searchParams.get('q') ?? '' })
      if (p === '/store/search' && mode === 'search-unavailable') return send(503, {})
      if (mode === 'catalog-unavailable') return send(503, { type: 'search_unavailable', message: 'Search unavailable' })
      const limit = Number(url.searchParams.get('limit') ?? 12)
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const empty = mode === 'search-empty' || url.searchParams.get('q') === 'missing' || mode === 'catalog-empty' || url.searchParams.get('filter[size]') === 'NONE'
      // Fixed public contract responses, not a second implementation of search.
      const total = empty ? 0 : mode === 'catalog-window' ? 11100 : url.searchParams.has('filter[size]') ? 3 : 25
      const accessibleTotal = Math.min(total, 5000)
      return send(200, { products: offset >= accessibleTotal || empty ? [] : Array.from({ length: Math.min(limit, accessibleTotal - offset) }, (_, n) => ({ id: 'prod_fixture_' + (offset + n), variant_id: null, title: n === 0 && offset === 0 ? 'Товар Foundation' : 'Товар ' + (offset + n + 1), description: '', handle: 'fixture-product', sku: 'FIXTURE', thumbnail: null, price: { amount: 1200, currency_code: 'rub' }, in_stock: true, category_handles: ['t-shirts'], collection_handles: ['summer'], attributes: {} })), pagination: { total, accessibleTotal, limit, offset, hasMore: offset + limit < accessibleTotal }, facets: [
        { code: 'price', label: 'Цена', type: 'range', unit: 'RUB', min: 0, max: 2500 },
        { code: 'size', label: 'Размер', type: 'checkbox', options: [{ value: 'S', label: 'S', count: 3, selected: url.searchParams.get('filter[size]') === 'S' }, { value: 'M', label: 'M', count: 22, selected: false }] },
        { code: 'color', label: 'Цвет', type: 'color', options: [{ value: 'Чёрный', label: 'Чёрный', count: 3, selected: false }] },
        { code: 'brand', label: 'Бренд', type: 'select', options: [{ value: 'demo', label: 'Демо', count: 25, selected: false }] },
        { code: 'eco', label: 'Эко', type: 'boolean', options: [{ value: 'false', label: 'Нет', count: 3, selected: false }] },
        { code: 'rating', label: 'Рейтинг', type: 'range', unit: '', min: 1, max: 5 },
      ], sortOptions: ['relevance','price_asc','price_desc','newest','title_asc'] })
    }
    if (p === '/store/orders') return send(200, { orders: [], count: 0, limit: Number(url.searchParams.get('limit') ?? 10), offset: Number(url.searchParams.get('offset') ?? 0) })
    if (p === '/store/available-collections') return send(200, { collections: [{ id: 'pcol_fixture', title: 'Летняя коллекция', handle: 'summer' }], count: 1, limit: 50, offset: 0 })
    if (p === '/store/regions') return send(200, { regions: [{ id: 'reg_fixture', name: 'Россия', currency_code: 'rub', countries: [{ iso_2: 'ru', display_name: 'Россия', name: 'Russia' }] }], count: 1 })
    if (p === '/store/products' && mode === 'products-empty') return send(200, { products: [], count: 0, limit: 6, offset: 0 })
    if (p === '/store/products' && mode === 'products-unavailable') return send(503, { message: 'Fixture products unavailable' })
    if (p === '/store/products') {
      if (mode === 'product-unavailable') return send(503, {})
      const ids = [...url.searchParams].filter(([key]) => /^id(?:\[.*\])?$/.test(key)).map(([,value]) => value)
      const handle = url.searchParams.get('handle') ?? (ids.includes('prod_multi') ? 'fixture-multi' : null)
      let item = { ...product, categories: [{ id: 'pcat_fixture', name: 'Футболки', handle: 't-shirts' }] }
      if (handle === 'fixture-multi') item = { ...item, id: 'prod_multi', handle, images: [{ id: 'img1', url: '/content/hero-main.svg' }, { id: 'img2', url: '/content/banner-express.svg' }], options: [{ id: 'opt_color', title: 'Цвет', values: [{ id: 'val1', value: 'Красный' }, { id: 'val2', value: 'Синий' }] }], variants: [
        { id: 'variant_red', title: 'Красный', sku: 'RED', manage_inventory: true, inventory_quantity: 5, options: [{ option_id: 'opt_color', value: 'Красный' }], calculated_price: { calculated_amount: 900, original_amount: 1200, currency_code: 'rub' } },
        { id: 'variant_blue', title: 'Синий', sku: 'BLUE', manage_inventory: true, inventory_quantity: 0, options: [{ option_id: 'opt_color', value: 'Синий' }], calculated_price: { calculated_amount: 1500, original_amount: 1500, currency_code: 'rub' } },
      ] }
      if (handle === 'fixture-sold-out') item = { ...item, handle, variants: [{ ...product.variants[0], manage_inventory: true, inventory_quantity: 0 }] }
      if (handle && !['fixture-product', 'fixture-multi', 'fixture-sold-out'].includes(handle)) item = null
      return send(200, { products: item ? (ids.includes('prod_multi') && ids.includes('prod_fixture') ? [item, product] : [item]) : [], count: item ? 1 : 0, limit: 12, offset: 0 })
    }
    if (p.startsWith('/store/content/navigation/')) {
      if (mode === 'unavailable') return send(503, { message: 'Fixture unavailable' })
      if (mode === 'empty') return send(404, {})
      return send(200, await load('navigation/' + p.split('/').at(-1) + '.json'))
    }
    if (p === '/store/content/site-settings') {
      if (mode === 'unavailable') return send(503, { message: 'Fixture unavailable' })
      if (mode === 'empty') return send(404, {})
      return send(200, { ...await load('site-settings.json'), favicon: { url: '/content/hero-main.svg', alt: 'Fixture favicon' } })
    }
    if (p === '/store/content/home') {
      if (mode === 'home-empty') return send(404, {})
      if (mode === 'home-unavailable') return send(503, {})
      return send(200, { hero: { title: mode === 'home-updated' ? 'Изменено без пересборки' : 'Главная Foundation', subtitle: 'Данные из CMS', ctaUrl: '/catalog', ctaLabel: 'В каталог', image: { url: '/content/hero-main.svg', alt: 'Главный баннер', width: 1200, height: 400 } }, blocks: [
        { type: 'text', heading: 'Текстовый блок', text: '**SSR Markdown** [Доставка](/delivery) <script>attack()</script>' },
        { type: 'image', image: { url: '/content/hero-main.svg', alt: 'Изображение блока', width: 1200, height: 400 }, url: '/catalog', caption: 'Подпись изображения' },
        { type: 'link', label: 'Все новости', url: '/news', note: 'Новости магазина' },
      ] })
    }
    if (p === '/store/content/banners') {
      if (mode === 'home-empty') return send(200, [])
      if (mode === 'banner-unavailable') return send(503, {})
      return send(200, [{ ...await load('banners/express-delivery.json'), mobileImage: { url: '/content/banner-black-friday.svg', alt: 'Mobile fixture', width: 1200, height: 300 } }])
    }
    if (p === '/store/content/pages/about') return send(200, page)
    if (p === '/store/forms/contact') return send(200, { form })
    if (p === '/store/content/news-categories') return send(200, [])
    if (p === '/store/content/news') return send(200, { items: [], total: 0, limit: 10, offset: 0 })
    return send(404, { message: 'Fixture not found' })
  } catch { send(500, { message: 'Fixture failure' }) }
})
server.listen(19096, '127.0.0.1', () => console.log('Isolated UI fixture (in-memory writes): 127.0.0.1:19096'))
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => server.close())
