// Search acceptance only against the explicit loopback fixture. No DB/index writes.
import assert from 'node:assert/strict'
const base = 'http://127.0.0.1:19306'
const control = 'http://127.0.0.1:19096/__fixture'
async function mode(mode) { assert.equal((await fetch(control, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode }) })).status, 200) }
async function page(path) { const response = await fetch(base + path, { redirect: 'manual' }); return { status: response.status, text: await response.text() } }
try {
  await mode('normal')
  const empty = await page('/search')
  assert.equal(empty.status, 200); assert.ok(empty.text.includes('Введите название'))
  assert.equal((await (await fetch(control)).json()).searchRequests.length, 0)
  const initial = await page('/search?q=fixture&utm_source=acceptance')
  assert.equal(initial.status, 200)
  for (const text of ['role="search"', 'role="combobox"', 'name="robots" content="noindex,follow"', 'Товар Foundation', 'Найдено товаров: 25', 'Размер', 'Категория', 'По релевантности']) assert.ok(initial.text.includes(text), text)
  assert.ok(initial.text.includes('rel="canonical" href="http://127.0.0.1:19306/search?q=fixture"'))
  assert.equal((initial.text.match(/<article\b/g) ?? []).length, 12)
  const second = await page('/search?q=fixture&page=2&limit=24&filter%5Bcolor%5D=Чёрный')
  assert.equal(second.status, 200)
  assert.equal((second.text.match(/<article\b/g) ?? []).length, 1)
  assert.ok(second.text.includes('Чёрный'))
  assert.ok(second.text.includes('q=fixture'))
  const filtered = await page('/search?q=fixture&filter%5Bsize%5D=S&price_min=0&in_stock=false&sort=price_asc')
  assert.ok(filtered.text.includes('Найдено товаров: 3'))
  for (const text of ['Цена от: 0', 'Есть отсутствующие варианты', 'Размер: S']) assert.ok(filtered.text.includes(text),text)
  const missing = await page('/search?q=missing')
  assert.equal(missing.status,200);assert.ok(missing.text.includes('ничего не найдено'))
  assert.equal((await page('/search?q=fixture&limit=13&page=2')).status,302)
  await mode('search-unavailable')
  const failure = await page('/search?q=fixture')
  assert.equal(failure.status,503);assert.ok(failure.text.includes('Не удалось выполнить поиск'));assert.ok(!failure.text.includes('ничего не найдено'))
  const noQuery = await page('/search')
  assert.equal(noQuery.status,200)
  console.log('PASS search SSR/noindex/canonical, empty query without I/O, backend counts/facets, URL filters/price0/stockfalse/sort/page12/24, empty vs503 and limit normalization')
} finally { await mode('normal') }
