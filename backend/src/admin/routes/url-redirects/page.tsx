import { defineRouteConfig } from "@medusajs/admin-sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Button, Container, Heading, Input, Label, Select, Switch, Table, Text, Textarea, usePrompt } from "@medusajs/ui"
import { adminFetch } from "../../lib/admin-fetch"
import type { UrlEntityType, UrlRedirectInput } from "../../../types/url-redirects"
type Row = UrlRedirectInput & { id: string; active: boolean; comment: string; origin: "manual" | "automatic" }
const types: UrlEntityType[] = ["product", "category", "collection", "page", "news"]
const labels = { product: "Товар", category: "Категория", collection: "Коллекция", page: "Страница", news: "Новость" }
const empty = (): UrlRedirectInput => ({ from_path: "", target_type: "product", target_id: "", active: true, comment: "" })
const Redirects = () => {
  const cache = useQueryClient(), prompt = usePrompt()
  const [q, setQ] = useState(""), [type, setType] = useState("all"), [active, setActive] = useState("all"), [origin, setOrigin] = useState("all"), [offset, setOffset] = useState(0)
  const [editing, setEditing] = useState<string | null | undefined>(undefined), [form, setForm] = useState(empty)
  const query = new URLSearchParams({ q, limit: "20", offset: String(offset), ...(type === "all" ? {} : { target_type: type }), ...(active === "all" ? {} : { active }), ...(origin === "all" ? {} : { origin }) }).toString()
  const state = useQuery({ queryKey: ["url-redirects", query], queryFn: () => adminFetch<{ redirects: Row[]; count: number }>(`/admin/url-redirects?${query}`) })
  const save = useMutation({ mutationFn: () => adminFetch(`/admin/url-redirects${editing ? `/${encodeURIComponent(editing)}` : ""}`, { method: "POST", body: form }), onSuccess: async () => { setEditing(undefined); await cache.invalidateQueries({ queryKey: ["url-redirects"] }) } })
  const remove = useMutation({ mutationFn: (id: string) => adminFetch(`/admin/url-redirects/${encodeURIComponent(id)}`, { method: "DELETE" }), onSuccess: () => cache.invalidateQueries({ queryKey: ["url-redirects"] }) })
  return <Container className="space-y-4">
    <div className="flex justify-between"><Heading>Редиректы</Heading><Button onClick={() => { setForm(empty()); setEditing(null); save.reset() }}>Создать редирект</Button></div>
    <Text>Постоянные 301-переходы к текущему URL сущности. Цель задается ее ID; внешние адреса запрещены.</Text>
    <Input aria-label="Поиск редиректов" placeholder="Поиск по исходному URL или комментарию" value={q} onChange={e => { setQ(e.target.value); setOffset(0) }} />
    <div className="flex gap-4">
      <Select value={type} onValueChange={v => { setType(v); setOffset(0) }}><Select.Trigger aria-label="Тип цели"><Select.Value /></Select.Trigger><Select.Content><Select.Item value="all">Все типы</Select.Item>{types.map(t => <Select.Item key={t} value={t}>{labels[t]}</Select.Item>)}</Select.Content></Select>
      <Select value={active} onValueChange={v => { setActive(v); setOffset(0) }}><Select.Trigger aria-label="Активность"><Select.Value /></Select.Trigger><Select.Content><Select.Item value="all">Любая активность</Select.Item><Select.Item value="true">Активные</Select.Item><Select.Item value="false">Отключенные</Select.Item></Select.Content></Select>
      <Select value={origin} onValueChange={v => { setOrigin(v); setOffset(0) }}><Select.Trigger aria-label="Источник"><Select.Value /></Select.Trigger><Select.Content><Select.Item value="all">Все источники</Select.Item><Select.Item value="manual">Вручную</Select.Item><Select.Item value="automatic">Автоматически</Select.Item></Select.Content></Select>
    </div>
    {editing !== undefined && <form className="space-y-3" onSubmit={e => { e.preventDefault(); save.mutate() }}>
      <Heading level="h2">{editing ? "Редактирование редиректа" : "Новый редирект"}</Heading>
      <Label htmlFor="redirect-from">Исходный URL</Label><Input id="redirect-from" required value={form.from_path} onChange={e => setForm({ ...form, from_path: e.target.value })} placeholder="/product/old-handle" />
      <Label>Тип сущности</Label><Select value={form.target_type} onValueChange={v => setForm({ ...form, target_type: v as UrlEntityType })}><Select.Trigger aria-label="Тип сущности"><Select.Value /></Select.Trigger><Select.Content>{types.map(t => <Select.Item key={t} value={t}>{labels[t]}</Select.Item>)}</Select.Content></Select>
      <Label htmlFor="redirect-target">ID цели</Label><Input id="redirect-target" required value={form.target_id} onChange={e => setForm({ ...form, target_id: e.target.value })} />
      <div className="flex gap-2"><Switch id="redirect-active" checked={form.active} onCheckedChange={v => setForm({ ...form, active: v })} /><Label htmlFor="redirect-active">Активен</Label></div>
      <Label htmlFor="redirect-comment">Комментарий</Label><Textarea id="redirect-comment" maxLength={1000} value={form.comment} onChange={e => setForm({ ...form, comment: e.target.value })} />
      {save.error && <Text role="alert">{save.error.message}</Text>}<div className="flex gap-2"><Button type="submit" isLoading={save.isPending}>Сохранить</Button><Button type="button" variant="secondary" onClick={() => setEditing(undefined)}>Отмена</Button></div>
    </form>}
    {state.error ? <Text role="alert">{state.error.message}</Text> : state.isPending ? <Text>Загрузка…</Text> : <><Table><Table.Header><Table.Row>{["Исходный URL", "Тип", "ID цели", "Активен", "Источник", "Действия"].map(v => <Table.HeaderCell key={v}>{v}</Table.HeaderCell>)}</Table.Row></Table.Header><Table.Body>{state.data.redirects.map(row => <Table.Row key={row.id}><Table.Cell>{row.from_path}</Table.Cell><Table.Cell>{labels[row.target_type]}</Table.Cell><Table.Cell>{row.target_id}</Table.Cell><Table.Cell>{row.active ? "Да" : "Нет"}</Table.Cell><Table.Cell>{row.origin === "automatic" ? "Автоматически" : "Вручную"}</Table.Cell><Table.Cell><Button variant="secondary" onClick={() => { setEditing(row.id); setForm({ from_path: row.from_path, target_type: row.target_type, target_id: row.target_id, active: row.active, comment: row.comment }); save.reset() }}>Изменить</Button><Button variant="danger" disabled={remove.isPending} onClick={async () => { if (await prompt({ title: "Удалить редирект?", description: row.from_path, confirmText: "Удалить", cancelText: "Отмена" })) remove.mutate(row.id) }}>Удалить</Button></Table.Cell></Table.Row>)}</Table.Body></Table><Text>Всего: {state.data.count}</Text><div className="flex gap-2"><Button disabled={!offset} onClick={() => setOffset(offset - 20)}>Назад</Button><Button disabled={offset + 20 >= state.data.count} onClick={() => setOffset(offset + 20)}>Далее</Button></div></>}
    {remove.error && <Text role="alert">{remove.error.message}</Text>}
  </Container>
}
export const config = defineRouteConfig({ label: "Редиректы" })
export default Redirects
