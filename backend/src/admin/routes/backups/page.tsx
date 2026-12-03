import { defineRouteConfig } from '@medusajs/admin-sdk'
import { Button, Container, Heading, Table, Text, usePrompt } from '@medusajs/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'
import { adminFetch } from '../../lib/admin-fetch'
import type { BackupStatus } from '../../../types/backups'

const states = { running: 'Выполняется', completed: 'Создано', failed: 'Ошибка — обратитесь к оператору', unknown: 'Прервано — требуется проверка оператора' }
const stages = ['Подготовка', 'Дамп PostgreSQL', 'Файлы и конфигурация', 'Шифрование', 'Проверка готового архива']
const Backups = () => {
  const prompt = usePrompt(), cache = useQueryClient(), requestId = useRef<string | null>(null)
  const result = useQuery({ queryKey: ['backups'], queryFn: () => adminFetch<BackupStatus>('/admin/backups'), refetchInterval: query => query.state.data?.jobs.some(job => job.state === 'running') ? 2000 : 15000, retry: false })
  const create = useMutation({ mutationFn: async () => {
    requestId.current ??= crypto.randomUUID()
    return adminFetch('/admin/backups', { method: 'POST', body: {}, headers: { 'Idempotency-Key': requestId.current } })
  }, onSuccess: async () => { requestId.current = null; await cache.invalidateQueries({ queryKey: ['backups'] }) } })
  const start = async () => { if (await prompt({ title: 'Создать резервную копию?', description: 'Магазин продолжит работать. На время копирования исключите импорт, изменение медиа, конфигурации и миграции. Скачиваемый архив зашифрован; для восстановления нужен отдельный ключ.', confirmText: 'Создать бэкап', cancelText: 'Отмена' })) create.mutate() }
  return <Container className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-4"><Heading>Резервные копии</Heading><Button disabled={!result.data || result.data.busy || create.isPending} onClick={start}>Создать бэкап</Button></div>
    <Text>Тот же backup CLI: база, файлы и конфигурация в зашифрованном архиве. Приватный ключ хранится у оператора. Готовая копия не заменяет проверку восстановления.</Text>
    {result.isPending && <Text role="status">Проверка исполнителя…</Text>}
    {result.error && <Text role="alert">{result.error.message}</Text>}
    {create.error && <Text role="alert">{create.error.message}</Text>}
    <Button variant="secondary" onClick={() => void result.refetch()}>Обновить</Button>
    {result.data && <>
      <section className="space-y-3"><Heading level="h2">История операций</Heading><Text>История сохраняет результат запуска. Наличие файлов проверяется отдельно в списке доступных копий.</Text>{!result.data.jobs.length && <Text>Копирование из Admin еще не запускалось.</Text>}{result.data.jobs.map(job => <div key={job.id} className="space-y-1 rounded border p-4"><Text>{new Date(job.started_at).toLocaleString()} — {states[job.state]}</Text>{job.state === 'running' && <Text role="status">{stages[job.stage]}</Text>}{job.archive && <Text className="break-all">{job.archive}</Text>}{job.state === 'completed' && job.archive_available === false && <Text role="status">Архив не найден в папке копий. Возможно, он перемещен или удален вне Admin.</Text>}{job.sha256 && <Text className="break-all">SHA-256: {job.sha256}</Text>}</div>)}</section>
      <section className="space-y-3"><Heading level="h2">Доступные копии</Heading><Text>Всего: {result.data.count}. Показаны последние 20. Незавершенные файлы недоступны.</Text>
        <Table><Table.Header><Table.Row><Table.HeaderCell>Архив</Table.HeaderCell><Table.HeaderCell>Дата</Table.HeaderCell><Table.HeaderCell>Размер</Table.HeaderCell><Table.HeaderCell>Действие</Table.HeaderCell></Table.Row></Table.Header><Table.Body>{result.data.archives.map(item => <Table.Row key={item.id}><Table.Cell>{item.name}</Table.Cell><Table.Cell>{new Date(item.created_at).toLocaleString()}</Table.Cell><Table.Cell>{(item.size / 1024 / 1024).toFixed(1)} МБ</Table.Cell><Table.Cell><Button variant="secondary" asChild><a href={`/admin/backups/${encodeURIComponent(item.id)}/download`}>Скачать .age</a></Button></Table.Cell></Table.Row>)}</Table.Body></Table>
      </section>
    </>}
  </Container>
}
export const config = defineRouteConfig({ label: 'Резервные копии' })
export default Backups
