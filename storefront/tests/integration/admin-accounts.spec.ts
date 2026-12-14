import { describe, expect, it } from 'vitest'

// Native Admin lifecycle compatibility; only the isolated runner can load this file.
const base = process.env.NUXT_MEDUSA_URL!
async function request<T>(path: string, method = 'GET', token?: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return { status: response.status, data: await response.json().catch(() => null) as T }
}
describe('Native Admin accounts — isolated lifecycle', () => {
  it('invites a permanent operator, authenticates it and removes only that account', async () => {
    const login = await request<{ token: string }>('/auth/user/emailpass', 'POST', undefined, {
      email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD,
    })
    expect(login.status).toBe(200)
    const admin = login.data.token
    expect((await request('/admin/users')).status).toBe(401)
    const email = `operator-${crypto.randomUUID()}@example.test`
    const password = crypto.randomUUID()
    let userId: string | undefined
    let inviteId: string | undefined
    try {
      const invitation = await request<{ invite: { id: string; token: string } }>('/admin/invites', 'POST', admin, { email })
      expect(invitation.status).toBe(200)
      inviteId = invitation.data.invite.id
      expect(invitation.data.invite.token).toBeTruthy()
      const identity = await request<{ token: string }>('/auth/user/emailpass/register', 'POST', undefined, { email, password })
      expect(identity.status).toBe(200)
      const accepted = await request<{ user: { id: string } }>(`/admin/invites/accept?token=${encodeURIComponent(invitation.data.invite.token)}`, 'POST', identity.data.token, { first_name: 'Isolated operator' })
      expect(accepted.status).toBe(200)
      userId = accepted.data.user.id
      const operator = await request<{ token: string }>('/auth/user/emailpass', 'POST', undefined, { email, password })
      expect(operator.status).toBe(200)
      const me = await request<{ user: { id: string } }>('/admin/users/me', 'GET', operator.data.token)
      expect(me.status).toBe(200)
      expect(me.data.user.id).toBe(userId)
      // Regression: actor_type=user must get its own Admin URL, not a storefront reset link.
      expect((await request('/auth/user/emailpass/reset-password', 'POST', undefined, { identifier: email })).status).toBe(201)
      const mailpit = process.env.MAILPIT_HOST ?? process.env.MAILPIT_URL
      expect(mailpit).toBeTruthy()
      let letterId: string | undefined
      await expect.poll(async () => {
        const inbox = await fetch(`${mailpit}/api/v1/messages?limit=100`).then(response => response.json()) as { messages: { ID: string; To: { Address: string }[] }[] }
        letterId = inbox.messages.find(message => message.To.some(to => to.Address === email))?.ID
        return Boolean(letterId)
      }).toBe(true)
      const letter = await fetch(`${mailpit}/api/v1/message/${letterId}`).then(response => response.json()) as { Text: string }
      const link = new URL(letter.Text.match(/https?:\/\/[^\s]+reset-password\?[^\s]+/)![0])
      expect(link.origin).toBe(new URL(base).origin)
      expect(link.pathname).toBe('/app/reset-password')
      const resetToken = link.searchParams.get('token')!
      const payload = JSON.parse(Buffer.from(resetToken.split('.')[1]!, 'base64url').toString()) as { exp: number; iat: number; actor_type: string }
      expect(payload.actor_type).toBe('user')
      expect(payload.exp - payload.iat).toBe(900)
      const newPassword = crypto.randomUUID()
      expect((await request('/auth/user/emailpass/update', 'POST', resetToken, { email, password: newPassword })).status).toBe(200)
      expect((await request('/auth/user/emailpass/update', 'POST', resetToken, { email, password: crypto.randomUUID() })).status).toBe(401)
      expect((await request('/auth/user/emailpass', 'POST', undefined, { email, password })).status).toBe(401)
      expect((await request('/auth/user/emailpass', 'POST', undefined, { email, password: newPassword })).status).toBe(200)
      // Native access JWT remains valid after password reset; deleting its user must block it.
      expect((await request('/admin/users/me', 'GET', operator.data.token)).status).toBe(200)
      // Native API forbids self-deletion; another administrator must remove the account.
      expect((await request(`/admin/users/${userId}`, 'DELETE', operator.data.token)).status).toBe(400)
      expect((await request(`/admin/users/${userId}`, 'DELETE', admin)).status).toBe(200)
      expect((await request('/admin/users', 'GET', operator.data.token)).status).toBe(401)
      userId = undefined
      expect((await request('/auth/user/emailpass', 'POST', undefined, { email, password })).status).toBe(401)
    } finally {
      if (userId) await request(`/admin/users/${userId}`, 'DELETE', admin)
      if (inviteId) await request(`/admin/invites/${inviteId}`, 'DELETE', admin)
    }
  })
})
