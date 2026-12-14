// A test SMTP fault fixture, not a notification provider/service. No messages leave Docker.
import net from 'node:net'
import http from 'node:http'
import { readFileSync } from 'node:fs'
const project = process.env.INTEGRATION_TEST_PROJECT
if (process.env.NODE_ENV !== 'test' || !/^ecommerce-integration-\d{14}-\d+$/.test(project ?? '')) throw new Error('Isolated fixture only')
let mode = 'healthy'
const messages = [], sockets = new Set()
const smtp = net.createServer(socket => {
  sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => {})
  if (mode === 'timeout') return
  socket.write('220 fixture ESMTP\r\n')
  let buffer = '', body = '', data = false, recipient = ''
  socket.on('data', chunk => {
    buffer += chunk.toString()
    while (buffer.includes('\n')) {
      const at = buffer.indexOf('\n'), line = buffer.slice(0, at).replace(/\r$/, ''); buffer = buffer.slice(at + 1)
      if (data) {
        if (line === '.') {
          messages.push({ recipient, body }); data = false; body = ''
          if (mode === 'ambiguous') socket.destroy()
          else socket.write('250 accepted\r\n')
        } else body += line + '\n'
      } else if (/^(EHLO|HELO)/i.test(line)) socket.write('250-fixture\r\n250-AUTH PLAIN\r\n250 SIZE 1048576\r\n')
      else if (/^AUTH PLAIN /i.test(line)) {
        const valid = Buffer.from(line.slice(11), 'base64').toString().endsWith('\0fixture-only-password')
        socket.write(mode === 'auth-failure' || !valid ? '535 Authentication rejected recipient@example.test token=DO_NOT_LOG\r\n' : '235 authenticated\r\n')
      } else if (/^MAIL FROM/i.test(line)) socket.write('250 sender\r\n')
      else if (/^RCPT TO/i.test(line)) { recipient = /<([^>]+)>/.exec(line)?.[1] ?? ''; socket.write('250 recipient\r\n') }
      else if (/^DATA$/i.test(line)) { data = true; socket.write('354 data\r\n') }
      else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n')
      else socket.write('250 ok\r\n')
    }
  })
})
smtp.listen(2525, '0.0.0.0')
http.createServer(async (req, res) => {
  if (req.method === 'POST') {
    let body = ''; for await (const chunk of req) body += chunk
    const input = JSON.parse(body)
    if (!['healthy','outage','timeout','auth-failure','ambiguous'].includes(input.mode)) { res.writeHead(400).end(); return }
    mode = input.mode
    if (mode === 'outage') { for (const socket of sockets) socket.destroy(); if (smtp.listening) await new Promise(resolve => smtp.close(resolve)) }
    else if (!smtp.listening) await new Promise(resolve => smtp.listen(2525, '0.0.0.0', resolve))
  }
  const key = /^MEDUSA_PUBLISHABLE_KEY=(.*)$/m.exec(readFileSync('/server/test-config/.env','utf8'))?.[1]?.trim()
  res.setHeader('content-type','application/json'); res.end(JSON.stringify({ project, key, mode, messages }))
}).listen(2526, '0.0.0.0')
