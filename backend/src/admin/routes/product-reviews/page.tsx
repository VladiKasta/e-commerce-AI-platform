import { defineRouteConfig } from "@medusajs/admin-sdk"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { Button, Container, Heading, Input, Label, Select, Table, Text } from "@medusajs/ui"
import { reviewsApi, reviewStatusLabels } from "../../lib/product-reviews-api"
const ReviewsList = () => {
  const [url] = useSearchParams()
  const [product, setProduct] = useState(url.get("product_id") ?? ""), [status, setStatus] = useState(url.get("status") ?? "pending"), [rating, setRating] = useState(""), [q, setQ] = useState(""), [from, setFrom] = useState(""), [to, setTo] = useState(""), [offset, setOffset] = useState(0)
  const params = new URLSearchParams({ q, limit: "20", offset: String(offset), ...(product ? { product_id: product } : {}), ...(status ? { status } : {}), ...(rating ? { rating } : {}), ...(from ? { date_from: new Date(`${from}T00:00:00Z`).toISOString() } : {}), ...(to ? { date_to: new Date(`${to}T23:59:59Z`).toISOString() } : {}) }).toString()
  const state = useQuery({ queryKey: ["product-reviews", params], queryFn: () => reviewsApi.list(params) })
  return <Container className="flex flex-col gap-6"><Heading>Отзывы</Heading><div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
    <div className="flex flex-col gap-2"><Label htmlFor="reviews-search">Поиск</Label><Input id="reviews-search" placeholder="По заголовку или тексту" value={q} onChange={e => { setQ(e.target.value); setOffset(0) }} /></div>
    <div className="flex flex-col gap-2"><Label htmlFor="reviews-product">ID товара</Label><Input id="reviews-product" placeholder="ID товара" value={product} onChange={e => { setProduct(e.target.value); setOffset(0) }} /></div>
    <div className="flex flex-col gap-2"><Label>Статус</Label><Select value={status || "all"} onValueChange={v => { setStatus(v === "all" ? "" : v); setOffset(0) }}><Select.Trigger aria-label="Статус отзыва"><Select.Value /></Select.Trigger><Select.Content><Select.Item value="all">Все статусы</Select.Item>{Object.entries(reviewStatusLabels).map(([v, label]) => <Select.Item value={v} key={v}>{label}</Select.Item>)}</Select.Content></Select></div>
    <div className="flex flex-col gap-2"><Label>Оценка</Label><Select value={rating || "all"} onValueChange={v => { setRating(v === "all" ? "" : v); setOffset(0) }}><Select.Trigger aria-label="Оценка"><Select.Value /></Select.Trigger><Select.Content><Select.Item value="all">Все оценки</Select.Item>{[1, 2, 3, 4, 5].map(v => <Select.Item key={v} value={String(v)}>{v}/5</Select.Item>)}</Select.Content></Select></div>
    <div className="flex flex-col gap-2"><Label htmlFor="reviews-from">Дата от</Label><Input id="reviews-from" type="date" value={from} onChange={e => { setFrom(e.target.value); setOffset(0) }} /></div>
    <div className="flex flex-col gap-2"><Label htmlFor="reviews-to">Дата до</Label><Input id="reviews-to" type="date" value={to} onChange={e => { setTo(e.target.value); setOffset(0) }} /></div>
  </div>{state.error ? <Text>{state.error.message}</Text> : state.isPending ? <Text>Загрузка…</Text> : <><Table><Table.Header><Table.Row>{["Оценка", "Заголовок", "Статус", "Товар", "Дата"].map(v => <Table.HeaderCell key={v}>{v}</Table.HeaderCell>)}</Table.Row></Table.Header><Table.Body>{state.data.reviews.map(row => <Table.Row key={row.id}><Table.Cell>{row.rating}/5</Table.Cell><Table.Cell><Link to={`/product-reviews/${row.id}`}>{row.title}</Link></Table.Cell><Table.Cell>{reviewStatusLabels[row.status]}</Table.Cell><Table.Cell><Link to={`/products/${row.product_id}`}>{row.product_id}</Link></Table.Cell><Table.Cell>{new Date(row.created_at).toLocaleString()}</Table.Cell></Table.Row>)}</Table.Body></Table><div className="flex flex-wrap items-center justify-between gap-4"><Text>Всего: {state.data.count}</Text><div className="flex gap-2"><Button disabled={offset === 0} onClick={() => setOffset(offset - 20)}>Назад</Button><Button disabled={offset + 20 >= state.data.count} onClick={() => setOffset(offset + 20)}>Далее</Button></div></div></>}
  </Container>
}
export const config = defineRouteConfig({ label: "Отзывы" })
export default ReviewsList
