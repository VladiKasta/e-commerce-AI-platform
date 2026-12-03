import { defineRouteConfig } from "@medusajs/admin-sdk"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link } from "react-router-dom"
import { Button, Container, Heading, Input, Table, Text } from "@medusajs/ui"
import { formsApi } from "../../lib/forms-api"
const FormsList = () => {
  const [q, setQ] = useState(""), [offset, setOffset] = useState(0)
  const query = new URLSearchParams({ q, limit: "20", offset: String(offset) }).toString()
  const state = useQuery({ queryKey: ["forms", query], queryFn: () => formsApi.list(query) })
  return <Container className="flex flex-col gap-6"><div className="flex justify-between"><Heading>Формы</Heading><Link to="/forms/create"><Button>Создать форму</Button></Link></div>
    <Input placeholder="Поиск по названию или slug" value={q} onChange={e => { setQ(e.target.value); setOffset(0) }} />
    {state.error ? <Text>{state.error.message}</Text> : state.isPending ? <Text>Загрузка…</Text> : <><Table><Table.Header><Table.Row>{["Название", "Slug", "Активна", "Всего ответов", "Новых"].map(v => <Table.HeaderCell key={v}>{v}</Table.HeaderCell>)}</Table.Row></Table.Header><Table.Body>{state.data.forms.map(f => <Table.Row key={f.id}><Table.Cell><Link to={`/forms/${f.id}`}>{f.title}</Link></Table.Cell><Table.Cell>{f.slug}</Table.Cell><Table.Cell>{f.active ? "Да" : "Нет"}</Table.Cell><Table.Cell>{f.submissions?.total}</Table.Cell><Table.Cell>{f.submissions?.new}</Table.Cell></Table.Row>)}</Table.Body></Table><div className="flex flex-wrap items-center justify-between gap-4"><Text>Всего: {state.data.count}</Text><div className="flex gap-2"><Button disabled={offset === 0} onClick={() => setOffset(offset - 20)}>Назад</Button><Button disabled={offset + 20 >= state.data.count} onClick={() => setOffset(offset + 20)}>Далее</Button></div></div></>}
  </Container>
}
export const config = defineRouteConfig({ label: "Формы" })

export default FormsList
