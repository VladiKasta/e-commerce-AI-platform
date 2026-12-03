import { useEffect, useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, Container, Heading, Label, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { reviewsApi, reviewStatusLabels, type ReviewStatus } from "../../../lib/product-reviews-api"
const ReviewDetail = () => {
  const { id = "" } = useParams(), cache = useQueryClient(), navigate = useNavigate(), prompt = usePrompt()
  const state = useQuery({ queryKey: ["product-review", id], queryFn: () => reviewsApi.get(id) })
  const [status, setStatus] = useState<ReviewStatus>("pending"), [reply, setReply] = useState(""), [pending, setPending] = useState(false)
  useEffect(() => { if (state.data) { setStatus(state.data.review.status); setReply(state.data.review.store_reply ?? "") } }, [state.data])
  const run = async (fn: () => Promise<unknown>, reload = true) => { setPending(true); try { await fn(); await cache.invalidateQueries({ queryKey: ["product-reviews"] }); await cache.invalidateQueries({ queryKey: ["product-review-stats"] }); if (reload) await state.refetch(); toast.success("Сохранено") } catch (e) { toast.error(e instanceof Error ? e.message : "Ошибка") } finally { setPending(false) } }
  if (state.isPending) return <Container>Загрузка…</Container>
  if (state.error) return <Container>{state.error.message}</Container>
  const review = state.data.review
  return <Container className="flex flex-col gap-6"><Heading>{review.title}</Heading><Text>Оценка: {review.rating}/5</Text><Text>{review.body}</Text><Text>Создан: {new Date(review.created_at).toLocaleString()}</Text><Text>Проверенная покупка: <Link to={`/orders/${review.verified_order_id}`}>{review.verified_order_id}</Link></Text><Text>Покупатель: <Link to={`/customers/${review.customer_id}`}>{review.customer_id}</Link></Text><Link to={`/products/${review.product_id}`}>Открыть товар</Link>
    <Label className="flex flex-col gap-2">Статус<select value={status} onChange={e => setStatus(e.target.value as ReviewStatus)}>{Object.entries(reviewStatusLabels).map(([v, label]) => <option value={v} key={v}>{label}</option>)}</select></Label>
    <Label className="flex flex-col gap-2">Ответ представителя магазина<Textarea value={reply} onChange={e => setReply(e.target.value)} /></Label>
    <div className="flex flex-wrap gap-2"><Button disabled={pending} onClick={() => run(() => reviewsApi.update(id, { status, store_reply: reply.trim() || null }))}>Сохранить</Button>{(["published", "unpublished", "rejected", "pending"] as const).map(s => <Button variant="secondary" disabled={pending || review.status === s} key={s} onClick={() => run(() => reviewsApi.update(id, { status: s }))}>{reviewStatusLabels[s]}</Button>)}<Button variant="danger" disabled={pending} onClick={async () => { if (await prompt({ title: "Удалить отзыв?", description: "Отзыв и ответ магазина будут удалены без восстановления." })) await run(async () => { await reviewsApi.remove(id); navigate("/product-reviews") }, false) }}>Удалить</Button></div>
  </Container>
}
export default ReviewDetail
