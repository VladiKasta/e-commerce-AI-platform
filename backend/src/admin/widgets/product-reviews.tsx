import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { useQuery } from "@tanstack/react-query"
import { Link } from "react-router-dom"
import { Container, Heading, Text } from "@medusajs/ui"
import { reviewsApi } from "../lib/product-reviews-api"
const ProductReviewsWidget = ({ data }: { data: { id: string } }) => {
  const state = useQuery({ queryKey: ["product-review-stats", data.id], queryFn: () => reviewsApi.stats(data.id) })
  return <Container><Heading level="h2">Отзывы</Heading>{state.error ? <Text>{state.error.message}</Text> : state.isPending ? <Text>Загрузка…</Text> : <><Text>Средняя оценка: {state.data.stats.average.toFixed(2)} / 5</Text><Text>Опубликовано: {state.data.stats.count}; всего: {state.data.stats.total_count}; на модерации: {state.data.stats.pending_count}</Text>{[5, 4, 3, 2, 1].map(rating => <Text key={rating}>{rating}: {state.data.stats.distribution[String(rating)] ?? 0}</Text>)}</>}<Link to={`/product-reviews?product_id=${encodeURIComponent(data.id)}`}>Отзывы этого товара</Link></Container>
}
export const config = defineWidgetConfig({ zone: "product.details.after" })
export default ProductReviewsWidget
