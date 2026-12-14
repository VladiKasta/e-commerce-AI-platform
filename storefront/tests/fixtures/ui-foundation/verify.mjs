// Read-only storefront verification against the explicit loopback fixture only.
import assert from 'node:assert/strict'
const base = 'http://127.0.0.1:19306'
const control = 'http://127.0.0.1:19096/__fixture'
async function mode(value) {
  assert.equal((await fetch(control, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: value }) })).status, 200)
}
async function page(path) {
  const response = await fetch(base + path, { redirect: 'manual' })
  return { status: response.status, text: await response.text() }
}
try {
  await mode('normal')
  const cms = await page('/about')
  assert.equal(cms.status, 200)
  for (const fragment of ['<header','<footer','<strong>Безопасный контент</strong>','<title>Индивидуальный заголовок</title>','aria-label="Основная навигация"','aria-label="Навигация в подвале"','Ваше имя','Согласие fixture']) assert.ok(cms.text.includes(fragment),fragment)
  assert.equal((cms.text.match(/<main[\s>]/g) || []).length, 1)
  assert.ok(cms.text.includes('rel="icon"') && cms.text.includes('/content/hero-main.svg'))
  const { requests } = await (await fetch(control)).json()
  // Existing page SEO reads settings, and ContentNavigation reads footer again.
  // The new layout receives settings by props instead of adding a third call.
  for (const [path, count] of [['/store/content/site-settings',2],['/store/content/navigation/header',1],['/store/content/navigation/footer',2],['/store/regions',1]]) assert.equal(requests.filter(p => p === path).length, count, 'Unexpected SSR query count: '+path)
  assert.ok(!requests.some(p => /\/carts|\/customers|\/payment/.test(p)))
  console.log('PASS CMS SSR, individual SEO override, registered form, one main, bounded public queries (no extra layout settings read), no private reads')
  await mode('empty')
  const empty = await page('/about')
  assert.equal(empty.status, 200); assert.ok(empty.text.includes('Foundation Store')); assert.ok(empty.text.includes('href="/catalog"')); assert.ok(!empty.text.includes('mailto:')); assert.ok(!empty.text.includes('Меню временно недоступно'))
  console.log('PASS empty settings/navigation fallback without fabricated contacts or outage warning')
  await mode('unavailable')
  const failed = await page('/about')
  assert.equal(failed.status, 200); assert.ok(failed.text.includes('Меню временно недоступно')); assert.ok(failed.text.includes('href="/catalog"')); assert.ok(failed.text.includes('Часть информации'))
  console.log('PASS optional CMS outage is visible without blocking catalog access')
  await mode('normal')
  const catalog = await page('/catalog'); assert.equal(catalog.status, 200); assert.ok(catalog.text.includes('Товар Foundation'))
  assert.equal((catalog.text.match(/<main[\s>]/g) || []).length, 1)
  assert.equal((await page('/missing-foundation-page')).status, 404)
  console.log('PASS catalog SSR in shared layout and real 404')
} finally { await mode('normal') }
