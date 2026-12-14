#!/usr/bin/env node
import { run, parseAdminResult } from './operator.mjs'
const action = process.argv[2]
if (!['status', 'retry', 'retention-dry-run', 'retention-apply'].includes(action) || process.argv.length !== 3) throw new Error('Use notification-status/retry/retention commands; request only on stdin')
try {
  let input = { action }
  if (action === 'retention-dry-run') input = { action: 'retention', dryRun: true }
  if (action === 'retention-apply') {
    let body = ''; for await (const chunk of process.stdin) { body += chunk; if (body.length > 1024) throw new Error('Input too large') }
    if (JSON.parse(body).acknowledge !== 'notification-retention') throw new Error('Explicit retention acknowledgement required')
    input = { action: 'retention', dryRun: false, acknowledge: 'notification-retention' }
  }
  if (action === 'retry') {
    let body = ''
    for await (const chunk of process.stdin) { body += chunk; if (body.length > 1024) throw new Error('Input too large') }
    const request = JSON.parse(body)
    if (typeof request.id !== 'string' || !/^noti_[a-zA-Z0-9]+$/.test(request.id) || request.acknowledge !== 'smtp-fixed') throw new Error('Provide id and acknowledge=smtp-fixed on stdin')
    input = { action, id: request.id, acknowledge: request.acknowledge }
  }
  const output = await run(['docker', 'compose', 'run', '--rm', '-T', '--no-deps', 'init', 'pnpm', 'exec', 'medusa', 'exec', './src/scripts/notifications.ts'], { capture: true, input: JSON.stringify(input) })
  console.log(JSON.stringify(parseAdminResult(output, 'NOTIFICATION_RESULT '), null, 2))
} catch { console.error('Notification operation failed; check storage, selected operation and explicit apply/retry acknowledgement. No message data is printed.'); process.exitCode = 1 }
