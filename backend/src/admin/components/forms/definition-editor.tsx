import { Button, Input, Label, Select, Switch, Textarea, Text } from "@medusajs/ui"
import type { FormDefinition } from "../../lib/forms-api"
const types = ["text", "textarea", "email", "tel", "number", "select", "radio", "checkbox", "rating", "date", "file"] as const
export function DefinitionEditor({ value, onChange, tab }: { value: FormDefinition; onChange: (value: FormDefinition) => void; tab: "fields" | "settings" }) {
  const set = <K extends keyof FormDefinition>(key: K, next: FormDefinition[K]) => onChange({ ...value, [key]: next })
  const field = (index: number, patch: Partial<FormDefinition["fields"][number]>) => set("fields", value.fields.map((f, i) => i === index ? { ...f, ...patch } : f))
  const move = (index: number, delta: number) => { const fields = [...value.fields]; const target = index + delta; if (target < 0 || target >= fields.length) return; [fields[index], fields[target]] = [fields[target], fields[index]]; set("fields", fields.map((f, order) => ({ ...f, order }))) }
  const addField = () => {
    let next = 1
    while (value.fields.some(f => f.key === `field_${next}`)) next++
    set("fields", [...value.fields, { key: `field_${next}`, label: "Новое поле", type: "text", required: false, order: Math.max(-1, ...value.fields.map(f => f.order)) + 1 }])
  }
  if (tab === "settings") return <div className="flex flex-col gap-3">
    <Label className="flex flex-col gap-2">Название<Input value={value.title} onChange={e => set("title", e.target.value)} /></Label>
    <Label className="flex flex-col gap-2">Slug<Input value={value.slug} onChange={e => set("slug", e.target.value)} /></Label>
    <Label className="flex flex-col gap-2">Описание<Textarea value={value.description} onChange={e => set("description", e.target.value)} /></Label>
    <Label className="flex flex-col gap-2">Сообщение об успехе<Input value={value.success_message} onChange={e => set("success_message", e.target.value)} /></Label>
    <Label className="flex gap-2">Активна<Switch checked={value.active} onCheckedChange={v => set("active", v)} /></Label>
    <Label className="flex flex-col gap-2">Получатели уведомлений (через запятую)<Input value={value.notification_recipients.join(", ")} onChange={e => set("notification_recipients", e.target.value.split(",").map(v => v.trim()).filter(Boolean))} /></Label>
    <Label className="flex flex-col gap-2">Email-поле для подтверждения<Input value={value.confirmation_email_field ?? ""} onChange={e => set("confirmation_email_field", e.target.value || null)} /></Label>
    <Label className="flex gap-2">Требовать согласие<Switch checked={value.consent.required} onCheckedChange={required => set("consent", { ...value.consent, required })} /></Label>
    <Label className="flex flex-col gap-2">Текст согласия<Textarea value={value.consent.text} onChange={e => set("consent", { ...value.consent, text: e.target.value })} /></Label>
    <Label className="flex flex-col gap-2">Версия согласия<Input value={value.consent.version} onChange={e => set("consent", { ...value.consent, version: e.target.value })} /></Label>
  </div>
  return <div className="flex flex-col gap-4">{value.fields.map((f, index) => <fieldset className="rounded border p-3 flex flex-col gap-2" key={index}>
    <Text>Поле {index + 1}</Text>
    <Label className="flex flex-col gap-2">Код<Input value={f.key} onChange={e => field(index, { key: e.target.value })} /></Label>
    <Label className="flex flex-col gap-2">Подпись<Input value={f.label} onChange={e => field(index, { label: e.target.value })} /></Label>
    <Select value={f.type} onValueChange={type => field(index, { type: type as typeof f.type, min: undefined, max: undefined, min_length: undefined, max_length: undefined, max_file_size_mb: type === "file" ? 5 : undefined, options: ["select", "radio"].includes(type) ? f.options ?? [] : undefined })}><Select.Trigger><Select.Value /></Select.Trigger><Select.Content>{types.map(type => <Select.Item value={type} key={type}>{type}</Select.Item>)}</Select.Content></Select>
    <Label className="flex gap-2">Обязательное<Switch checked={f.required} onCheckedChange={required => field(index, { required })} /></Label>
    <Label className="flex flex-col gap-2">Placeholder<Input value={f.placeholder ?? ""} onChange={e => field(index, { placeholder: e.target.value })} /></Label>
    <Label className="flex flex-col gap-2">Подсказка<Input value={f.hint ?? ""} onChange={e => field(index, { hint: e.target.value })} /></Label>
    {f.type === "file" ? <div className="flex flex-col gap-2"><Label className="flex flex-col gap-2">Максимальный размер файла (MiB)<Input type="number" min={1} max={20} value={f.max_file_size_mb ?? 5} onChange={e => field(index, { max_file_size_mb: Number(e.target.value) })} /></Label><Text>Один файл, 5 MiB по умолчанию, до 20 MiB. Документы, фото и аудио; скачивание только менеджером. Общий предел ответа: 5 файлов / 20 MiB.</Text></div> : null}
    {["number", "rating"].includes(f.type) ? <div className="flex gap-2">{(["min", "max"] as const).map(key => <Label key={key}>{key}<Input type="number" value={f[key] ?? ""} onChange={e => field(index, { [key]: e.target.value === "" ? undefined : Number(e.target.value) })} /></Label>)}</div> : null}
    {["text", "textarea", "email", "tel"].includes(f.type) ? <div className="flex gap-2">{(["min_length", "max_length"] as const).map(key => <Label key={key}>{key}<Input type="number" value={f[key] ?? ""} onChange={e => field(index, { [key]: e.target.value === "" ? undefined : Number(e.target.value) })} /></Label>)}</div> : null}
    {["select", "radio"].includes(f.type) ? <Label className="flex flex-col gap-2">Варианты: value|подпись, по одному на строку<Textarea value={(f.options ?? []).map(o => `${o.value}|${o.label}`).join("\n")} onChange={e => field(index, { options: e.target.value.split("\n").map(line => { const [v, ...label] = line.split("|"); return { value: v, label: label.join("|") || v } }) })} /></Label> : null}
    <div className="flex gap-2"><Button variant="secondary" onClick={() => move(index, -1)} disabled={index === 0}>Выше</Button><Button variant="secondary" onClick={() => move(index, 1)} disabled={index === value.fields.length - 1}>Ниже</Button><Button variant="danger" onClick={() => set("fields", value.fields.filter((_, i) => i !== index))}>Удалить поле</Button></div>
  </fieldset>)}<Button variant="secondary" onClick={addField}>Добавить поле</Button></div>
}
