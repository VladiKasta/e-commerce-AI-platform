import { defineRouteConfig } from "@medusajs/admin-sdk"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { Button, Container, Heading, Input, Table, Text } from "@medusajs/ui"
import { reviewsApi, reviewStatusLabels } from "../../lib/product-reviews-api"
const ReviewsList = () => {
  const [url] = useSearchParams()
  const [product, setProduct] = useState(url.get("product_id") ?? ""), [status, setStatus] = useState(url.get("status") ?? "pending"), [rating, setRating] = useState(""), [q, setQ] = useState(""), [from, setFrom] = useState(""), [to, setTo] = useState(""), [offset, setOffset] = useState(0)
  const params = new URLSearchParams({ q, limit: "20", offset: String(offset), ...(product ? { product_id: product } : {}), ...(status ? { status } : {}), ...(rating ? { rating } : {}), ...(from ? { date_from: new Date(`${from}T00:00:00Z`).toISOString() } : {}), ...(to ? { date_to: new Date(`${to}T23:59:59Z`).toISOString() } : {}) }).toString()
  const state = useQuery({ queryKey: ["product-reviews", params], queryFn: () => reviewsApi.list(params) })
  return <Container><Heading>Отзывы</Heading><div className="flex flex-wrap gap-2">
    <Input placeholder="Поиск по заголовку или тексту" value={q} onChange={e => { setQ(e.target.value); setOffset(0) }} />
    <Input placeholder="ID товара" value={product} onChange={e => { setProduct(e.target.value); setOffset(0) }} />
    <select aria-label="Статус отзыва" value={status} onChange={e => { setStatus(e.target.value); setOffset(0) }}><option value="">Все статусы</option>{Object.entries(reviewStatusLabels).map(([v, label]) => <option value={v} key={v}>{label}</option>)}</select>
    <select aria-label="Оценка" value={rating} onChange={e => { setRating(e.target.value); setOffset(0) }}><option value="">Все оценки</option>{[1, 2, 3, 4, 5].map(v => <option key={v}>{v}</option>)}</select>
    <Input type="date" aria-label="Дата от" value={from} onChange={e => { setFrom(e.target.value); setOffset(0) }} /><Input type="date" aria-label="Дата до" value={to} onChange={e => { setTo(e.target.value); setOffset(0) }} />
  </div>{state.error ? <Text>{state.error.message}</Text> : state.isPending ? <Text>Загрузка…</Text> : <><Table><Table.Header><Table.Row>{["Оценка", "Заголовок", "Статус", "Товар", "Дата"].map(v => <Table.HeaderCell key={v}>{v}</Table.HeaderCell>)}</Table.Row></Table.Header><Table.Body>{state.data.reviews.map(row => <Table.Row key={row.id}><Table.Cell>{row.rating}/5</Table.Cell><Table.Cell><Link to={`/product-reviews/${row.id}`}>{row.title}</Link></Table.Cell><Table.Cell>{reviewStatusLabels[row.status]}</Table.Cell><Table.Cell><Link to={`/products/${row.product_id}`}>{row.product_id}</Link></Table.Cell><Table.Cell>{new Date(row.created_at).toLocaleString()}</Table.Cell></Table.Row>)}</Table.Body></Table><Text>Всего: {state.data.count}</Text><Button disabled={offset === 0} onClick={() => setOffset(offset - 20)}>Назад</Button><Button disabled={offset + 20 >= state.data.count} onClick={() => setOffset(offset + 20)}>Далее</Button></>}
  </Container>
}
export const config = defineRouteConfig({ label: "Отзывы" })
export default ReviewsList
