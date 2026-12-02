import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { Button, Container, Heading, Tabs, toast } from "@medusajs/ui"
import { emptyForm, formsApi } from "../../../lib/forms-api"
import { DefinitionEditor } from "../../../components/forms/definition-editor"
const CreateForm = () => {
  const [form, setForm] = useState(emptyForm), [pending, setPending] = useState(false), navigate = useNavigate()
  const save = async () => { setPending(true); try { const result = await formsApi.create(form); navigate(`/forms/${result.form.id}`) } catch (e) { toast.error(e instanceof Error ? e.message : "Ошибка сохранения") } finally { setPending(false) } }
  return <Container><Heading>Новая форма</Heading><Tabs defaultValue="settings"><Tabs.List><Tabs.Trigger value="fields">Поля</Tabs.Trigger><Tabs.Trigger value="settings">Настройки</Tabs.Trigger></Tabs.List><Tabs.Content value="fields"><DefinitionEditor tab="fields" value={form} onChange={setForm} /></Tabs.Content><Tabs.Content value="settings"><DefinitionEditor tab="settings" value={form} onChange={setForm} /></Tabs.Content></Tabs><Button disabled={pending} onClick={save}>Создать</Button></Container>
}

export default CreateForm
