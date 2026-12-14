import assert from 'node:assert/strict'
// Fixed test ports only; never points to a real shop or writes to business data.
const base = 'http://127.0.0.1:19306'
const control = 'http://127.0.0.1:19096/__fixture'
async function mode(mode) { assert.equal((await fetch(control, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode }) })).status, 200) }
async function home() { const r = await fetch(base + '/'); return { status: r.status, html: await r.text() } }
try {
  await mode('normal')
  const normal = await home()
  assert.equal(normal.status, 200)
  for (const text of ['Главная Foundation','<strong>SSR Markdown</strong>','Текстовый блок','Изображение блока','Подпись изображения','Все новости','Товар Foundation','source media="(max-width: 639px)"','canonical']) assert.ok(normal.html.includes(text), text)
  assert.ok(!normal.html.includes('<script>attack()'))
  assert.equal((normal.html.match(/<h1[\s>]/g) || []).length, 1)
  assert.equal((normal.html.match(/<main[\s>]/g) || []).length, 1)
  const requests = (await (await fetch(control)).json()).requests
  assert.equal(requests.filter(p => p === '/store/products').length, 1)
  assert.equal(requests.filter(p => p === '/store/content/home').length, 1)
  assert.equal(requests.filter(p => p === '/store/content/banners').length, 1)
  console.log('PASS hero/all block types/safe Markdown/banner/mobile source/SEO/products in initial SSR; one product fetch')
  await mode('home-updated')
  assert.ok((await home()).html.includes('Изменено без пересборки'))
  console.log('PASS CMS update without code change or rebuild')
  await mode('home-empty')
  const empty = await home(); assert.equal(empty.status, 200); assert.ok(empty.html.includes('Foundation Store')); assert.ok(!empty.html.includes('Предложения магазина')); assert.ok(empty.html.includes('Товар Foundation'))
  console.log('PASS missing home and no banners: catalog fallback, no fabricated CMS blocks')
  await mode('home-unavailable')
  assert.equal((await home()).status, 503)
  await mode('banner-unavailable')
  const banners = await home(); assert.equal(banners.status, 200); assert.ok(banners.html.includes('Предложения временно недоступны')); assert.ok(banners.html.includes('Товар Foundation'))
  await mode('products-unavailable')
  const failed = await home(); assert.equal(failed.status, 200); assert.ok(failed.html.includes('Не удалось загрузить товары')); assert.ok(failed.html.includes('<strong>SSR Markdown</strong>'))
  await mode('products-empty')
  const none = await home(); assert.equal(none.status, 200); assert.ok(none.html.includes('Товары пока не добавлены')); assert.ok(!none.html.includes('make seed'))
  console.log('PASS primary CMS outage503, optional banner/product errors and empty products')
} finally { await mode('normal') }
