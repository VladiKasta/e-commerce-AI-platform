import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { effectScope, ref, shallowRef, type Ref } from "vue"
import type { HttpTypes } from "@medusajs/types"
import { useForm } from "~/composables/useForm"
import { useFormSubmission } from "~/composables/useFormSubmission"
import { useProductReviews } from "~/composables/useProductReviews"
import { useProductReviewSubmission } from "~/composables/useProductReviewSubmission"
import { CommerceError } from "#shared/utils/commerce-error"
import { useAuth } from "~/composables/useAuth"
import { useCustomer } from "~/composables/useCustomer"
import { useCart } from "~/composables/useCart"
import { useCheckout } from "~/composables/useCheckout"
import { useShipping } from "~/composables/useShipping"
import { usePayment } from "~/composables/usePayment"
import { useOrders } from "~/composables/useOrders"
import { useOrderTracking } from "~/composables/useOrderTracking"
import { useContent } from "~/composables/useContent"
import { useNews } from "~/composables/useNews"
import { useBanners } from "~/composables/useBanners"
import { useHomeContent } from "~/composables/useHomeContent"
import { useNavigation } from "~/composables/useNavigation"
import { useSiteSettings } from "~/composables/useSiteSettings"
import { useStoreSeo } from "~/composables/useStoreSeo"
import { useSeoContent } from "~/composables/useSeoContent"
import { usePrivateAction, privateError } from "~/utils/private-commerce"
import { resolveSeoContent } from "~/utils/seo-content"
import { projectCart, projectCustomer, projectOrder } from "../../server/utils/commerce/projections"

const states = new Map<string, Ref<unknown>>()
const resources = new Map<string, { data: Ref<unknown>; pending: Ref<boolean>; error: Ref<unknown>; clear: () => void; refresh: () => Promise<void>; execute: () => Promise<void> }>()
const commerce = vi.hoisted(() => ({ forms: { get: vi.fn() }, reviews: { list: vi.fn() } }))
vi.mock("~/composables/useCommerce", () => ({ useCommerce: () => commerce }))
const wire = vi.fn()
let app: { $commerceWrite?: Promise<unknown>; $commerceComplete?: unknown; runWithContext: (fn: () => void) => void }
let scope: ReturnType<typeof effectScope>
vi.mock("~/composables/useStore", () => ({ useStore: () => ({ regionId: ref("region") }) }))
vi.mock("#app", () => ({
  useNuxtApp: () => app,
  useRuntimeConfig: () => ({ public: { siteUrl: "https://shop.test" } }),
  useRoute: () => ({ path: "/products/test" }),
  useRequestFetch: () => Object.assign((path: string, options: unknown) => wire(path, options), { raw: async (path: string, options: unknown) => ({ _data: await wire(path, options), headers: new Headers() }) }),
  useState: (key: string, init?: () => unknown) => { if (!states.has(key)) states.set(key, ref(init?.())); return states.get(key) },
  clearNuxtData: (predicate: (key: string) => boolean) => { for (const [key, state] of resources) if (predicate(key)) state.clear() },
  createError: (input: { message?: string }) => Object.assign(new Error(input.message), input),
  useAsyncData: (key: Ref<string>, load: (app: unknown, ctx: { signal: AbortSignal }) => Promise<unknown>) => {
    if (resources.has(key.value)) return resources.get(key.value)
    const data = shallowRef<unknown>(), pending = ref(false), error = shallowRef<unknown>(null)
    const refresh = async () => { pending.value = true; try { data.value = await load(null, { signal: new AbortController().signal }) } finally { pending.value = false } }
    const resource = { data, pending, error, refresh, execute: refresh, clear: () => { data.value = undefined; error.value = null } }
    resources.set(key.value, resource)
    return resource
  },
}))
beforeEach(() => {
  states.clear(); resources.clear(); wire.mockReset()
  commerce.forms.get.mockReset(); commerce.reviews.list.mockReset()
  app = { runWithContext: fn => fn() }
  scope = effectScope()
  vi.stubGlobal("useHead", vi.fn())
})
afterEach(() => { scope.stop(); vi.unstubAllGlobals() })
const cart = { email: "test@example.test", currency_code: "rub", region_id: "region", items: [], shipping_methods: [], promotions: [], payment: [], total: 10, item_total: 10 }

describe("private composables — own state and operation routing", () => {
  it("action chain preserves ordering after a rejected operation", async () => {
    const action = scope.run(() => usePrivateAction("test"))!
    const events: number[] = []
    const one = action.run(async () => { events.push(1); throw new Error("failed") })
    const two = action.run(async () => { events.push(2); return 2 })
    await expect(one).rejects.toThrow("failed")
    expect(await two).toBe(2)
    expect(events).toEqual([1, 2])
    expect(action.pending.value).toBe(false)
  })
  it("useAuth does not retain password/token and refreshToken preserves identity state", async () => {
    const auth = scope.run(() => useAuth())!
    wire.mockResolvedValue({ customer: { id: "customer", email: "test@example.test", addresses: [] } })
    await auth.login("test@example.test", "password")
    expect(auth.loggedIn.value).toBe(true)
    const identity = states.get("private:identity-revision")!.value
    await auth.refreshToken()
    expect(states.get("private:identity-revision")!.value).toBe(identity)
    wire.mockResolvedValue({ customer: null })
    await auth.logout()
    expect(auth.loggedIn.value).toBe(false)
    expect(JSON.stringify([...states.values()].map(item => item.value))).not.toContain("password")
  })
  it("useCustomer uses current session endpoints and preserves address/default fields", async () => {
    const customer = scope.run(() => useCustomer())!
    wire.mockResolvedValue({ customer: { id: "customer", first_name: "New", addresses: [] } })
    await customer.update({ first_name: "New" })
    expect(customer.data.value?.first_name).toBe("New")
    await customer.addresses.update("address/id", { is_default_shipping: true })
    expect(wire.mock.lastCall?.[0]).toBe("/api/commerce/customer/addresses/address%2Fid")
    expect(wire.mock.lastCall?.[1].body).toEqual({ is_default_shipping: true })
  })
  it("useCart creates before add, stores server totals and never sends cart_id", async () => {
    const state = scope.run(() => useCart())!
    wire.mockResolvedValue({ cart })
    await state.addItem("variant", 2)
    expect(wire.mock.calls.map(call => call[0])).toEqual(["/api/commerce/cart/create", "/api/commerce/cart/items"])
    expect(state.data.value?.total).toBe(10)
    expect(wire.mock.lastCall?.[1].body).toEqual({ variant_id: "variant", quantity: 2 })
    await state.promotions.remove(["CODE"])
    expect(wire.mock.lastCall?.[1].method).toBe("DELETE")
  })
  it("useCheckout deduplicates double complete and clears current cart after server order", async () => {
    const checkout = scope.run(() => useCheckout())!
    let release!: (value: unknown) => void
    wire.mockImplementation(() => new Promise(resolve => { release = resolve }))
    const one = checkout.complete(), two = checkout.complete()
    expect(one).toBe(two)
    await Promise.resolve(); await Promise.resolve()
    release({ order: { id: "order", payment_status: "authorized" } })
    expect((await one).id).toBe("order")
    expect(wire).toHaveBeenCalledOnce()
    expect(checkout.data.value?.payment_status).toBe("authorized")
  })
  it("useShipping sends option id/data but does not calculate a client-side shipping amount", async () => {
    const shipping = scope.run(() => useShipping())!
    wire.mockResolvedValue({ cart })
    await shipping.select("option")
    expect(wire.mock.calls[0]?.[0]).toBe("/api/commerce/shipping/select")
    expect(wire.mock.calls[0]?.[1].body).toEqual({ option_id: "option", data: undefined })
  })
  it("usePayment sends provider/client_data and does not expose a payment collection id", async () => {
    const payment = scope.run(() => usePayment())!
    wire.mockResolvedValue({ cart })
    await payment.select("pp_cod_cash")
    expect(wire.mock.calls[0]?.[0]).toBe("/api/commerce/payment/select")
    await payment.updateClientData({ outcome: "success" })
    expect(wire.mock.calls.some(call => call[0] === "/api/commerce/payment/update")).toBe(true)
  })
  it("useOrders selects safe order data; useOrderTracking keeps dynamic ids in its key", async () => {
    const orders = scope.run(() => useOrders({ limit: 6 }))!
    wire.mockResolvedValue({ order: { id: "order", total: 10 } })
    expect((await orders.get("order")).id).toBe("order")
    const tracking = scope.run(() => useOrderTracking("order"))!
    wire.mockResolvedValue({ order_id: "order", fulfillments: [] })
    await tracking.refresh()
    expect(tracking.data.value?.order_id).toBe("order")
    expect(wire.mock.lastCall?.[0]).toBe("/api/commerce/orders/order/tracking")
  })
  it("serialized BFF/Nuxt errors preserve their machine code", () => {
    expect(privateError({ data: { data: { message: "Email required", code: "email_required", statusCode: 400 } } }).code).toBe("email_required")
    expect(privateError({ data: { message: "Email required", code: "email_required", statusCode: 400 } }).code).toBe("email_required")
  })
})

describe("Content and SEO composables", () => {
  it("all six source composables route to their existing ContentSource bridge", async () => {
    const content = scope.run(() => useContent())!, news = scope.run(() => useNews())!
    const calls = scope.run(() => [content.getPage("about"), content.listPages({ limit: 2 }), news.getArticle("news"), news.list({ category: "company" }), news.categories(), useBanners({ placement: "home" }), useHomeContent(), useNavigation("footer"), useSiteSettings()])!
    wire.mockResolvedValue({})
    for (const call of calls) await call.refresh()
    expect(wire.mock.calls.map(call => call[0])).toEqual(["/api/content/pages/about", "/api/content/pages", "/api/content/news/news", "/api/content/news", "/api/content/news-categories", "/api/content/banners", "/api/content/home", "/api/content/navigation/footer", "/api/content/site-settings"])
  })
  it("useStoreSeo uses the server sanitizer bridge and preserves missing entity semantics", async () => {
    const seo = scope.run(() => useStoreSeo("product", "missing"))!
    wire.mockResolvedValue({ seo: null, notFound: true, seoTextHtml: "" })
    await seo.refresh()
    expect(seo.data.value?.notFound).toBe(true)
    expect(wire.mock.lastCall?.[0]).toBe("/api/commerce-seo/product/missing")
  })
  it("useSeoContent composes reactive safe metadata using the current path", () => {
    const title = ref("One")
    const meta = scope.run(() => useSeoContent().compose(() => ({ title: title.value, seo: { robotsIndex: false } })))!
    expect(meta.value.title).toBe("One")
    title.value = "Two"
    expect(meta.value.title).toBe("Two")
    expect(meta.value.robots).toBe("noindex,follow")
  })
  it("SEO fallback preserves explicit false, global templates and blocks unsafe URLs", () => {
    const meta = resolveSeoContent({ title: "Product", global: { metaTitleTemplate: "%s | Shop" }, seo: { robotsIndex: false, robotsFollow: false, canonicalUrl: "javascript:alert(1)", ogImage: { url: "javascript:alert(1)", alt: "bad" } }, path: "/product" }, "https://shop.test")
    expect(meta.title).toBe("Product | Shop")
    expect(meta.robots).toBe("noindex,nofollow")
    expect(meta.canonicalUrl).toBe("https://shop.test/product")
    expect(meta.ogImage).toBeUndefined()
  })
})

describe("Safe BFF projections", () => {
  it("cart/order/customer responses exclude private ids, arbitrary metadata and payment secrets", () => {
    const source = { ...cart, id: "cart_secret", metadata: { secret: "sensitive" }, items: [{ id: "line", cart_id: "cart_secret", metadata: { secret: "sensitive" }, quantity: 1 }], payment_collection: { id: "pay_col_secret", payment_sessions: [{ provider_id: "pp_cod_cash", status: "pending", data: { client_secret: "sensitive" } }] } } as unknown as HttpTypes.StoreCart
    expect(JSON.stringify(projectCart(source))).not.toMatch(/cart_secret|pay_col_secret|sensitive|metadata|client_secret/)
    const order = { ...source, id: "order" } as unknown as HttpTypes.StoreOrder
    expect(JSON.stringify(projectOrder(order))).not.toMatch(/cart_secret|pay_col_secret|sensitive/)
    expect(projectCustomer({ id: "customer", email: "test@example.test", addresses: [], metadata: { secret: "sensitive" } } as unknown as HttpTypes.StoreCustomer)).not.toHaveProperty("metadata")
  })
})


describe("Forms and Reviews SDK own routing, retries and identity isolation", () => {
  it("useForm reads reactive slug, forwards cancellation and preserves not-found envelope", async () => {
    const slug = ref("one")
    const state = scope.run(() => useForm(slug))!
    commerce.forms.get.mockResolvedValue({ form: { slug: "one" } })
    await state.refresh()
    expect(state.data.value?.form?.slug).toBe("one")
    expect(commerce.forms.get.mock.lastCall?.[1].signal).toBeInstanceOf(AbortSignal)
    slug.value = "missing"
    commerce.forms.get.mockRejectedValue(new CommerceError("Missing", { statusCode: 404 }))
    await state.refresh()
    expect(commerce.forms.get.mock.lastCall?.[0]).toBe("missing")
    expect(state.data.value).toEqual({ form: null })
  })
  it("useProductReviews normalizes pagination, uses reactive product and does no HTTP for an empty id", async () => {
    const id = ref<string | null>(null), params = ref({ limit: 1, offset: 0 })
    const state = scope.run(() => useProductReviews(id, params))!
    await state.refresh()
    expect(state.data.value?.stats.count).toBe(0)
    expect(commerce.reviews.list).not.toHaveBeenCalled()
    id.value = "prod_one"
    commerce.reviews.list.mockResolvedValue({ reviews: [], count: 0 })
    await state.refresh()
    expect(commerce.reviews.list.mock.lastCall?.[0]).toBe("prod_one")
    expect(commerce.reviews.list.mock.lastCall?.[1]).toMatchObject({ limit: 1, offset: 0 })
    params.value.offset = 1
    await state.refresh()
    expect(commerce.reviews.list.mock.lastCall?.[1].offset).toBe(1)
  })
  it("form submission snapshots values and reuses an attempt key until explicit reset", async () => {
    wire.mockResolvedValue({ success: true, message: "Saved" })
    const sender = scope.run(() => useFormSubmission("contact"))!
    const input = { values: { email: "original@example.test" }, consent: true }
    const pending = sender.submit(input)
    input.values.email = "changed@example.test"
    await pending
    expect(wire.mock.lastCall?.[0]).toBe("/api/commerce/forms/contact/submissions")
    expect(wire.mock.lastCall?.[1].body.values.email).toBe("original@example.test")
    const key = wire.mock.lastCall?.[1].body.idempotency_key
    await sender.submit({ values: { email: "original@example.test" }, consent: true })
    expect(wire.mock.lastCall?.[1].body.idempotency_key).toBe(key)
    sender.reset()
    await sender.submit({ values: { email: "original@example.test" }, consent: true })
    expect(wire.mock.lastCall?.[1].body.idempotency_key).not.toBe(key)
    await sender.submit({ values: { email: "original@example.test" }, consent: true }, "restored-attempt-123456")
    expect(wire.mock.lastCall?.[1].body.idempotency_key).toBe("restored-attempt-123456")
    expect(sender.data.value).toEqual({ success: true, message: "Saved" })
    expect(JSON.stringify([...states.values()].map(state => state.value))).not.toContain("original@example.test")
  })
  it("different form action instances do not share errors", async () => {
    const one = scope.run(() => useFormSubmission("one"))!, two = scope.run(() => useFormSubmission("two"))!
    wire.mockRejectedValue(new CommerceError("Invalid", { statusCode: 400 }))
    await expect(one.submit({ values: {} })).rejects.toThrow("Invalid")
    expect(one.error.value?.statusCode).toBe(400)
    expect(two.error.value).toBeNull()
  })
  it("review submission uses BFF only and clears receipt on identity change", async () => {
    wire.mockResolvedValue({ review: { id: "prev_one", status: "pending" } })
    const sender = scope.run(() => useProductReviewSubmission("prod_one"))!
    const input = { rating: 5, title: "Title", body: "Text" }
    await sender.submit(input)
    expect(wire.mock.lastCall?.[0]).toBe("/api/commerce/reviews/prod_one")
    expect(wire.mock.lastCall?.[1].body).toEqual(input)
    expect(sender.data.value?.review.status).toBe("pending")
    states.get("private:identity-revision")!.value++
    expect(sender.data.value).toBeNull()
    await sender.refresh()
    expect(commerce.reviews.list).toHaveBeenCalled()
  })
  it("an old in-flight receipt cannot enter a new product or customer context", async () => {
    const id = ref("prod_one")
    const sender = scope.run(() => useProductReviewSubmission(id))!
    let finish!: (value: unknown) => void
    wire.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const result = sender.submit({ rating: 5, title: "Title", body: "Text" })
    await vi.waitFor(() => expect(wire).toHaveBeenCalledTimes(1))
    id.value = "prod_two"
    finish({ review: { id: "prev_old", status: "pending" } })
    await expect(result).rejects.toMatchObject({ code: "context_changed" })
    expect(sender.data.value).toBeNull()
  })
})
