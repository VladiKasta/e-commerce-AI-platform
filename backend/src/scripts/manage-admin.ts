import { readFileSync } from 'node:fs'
import type { ExecArgs } from '@medusajs/framework/types'
import { ContainerRegistrationKeys, MedusaError, Modules } from '@medusajs/framework/utils'
import { createUsersWorkflow, removeUserAccountWorkflow } from '@medusajs/medusa/core-flows'

export interface AdminCommand {
  action: 'bootstrap' | 'create' | 'list' | 'password' | 'email' | 'remove'
  email?: string
  password?: string
  newEmail?: string
  confirmEmail?: string
}
export function parseAdminCommand(value: unknown): AdminCommand {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Invalid operator request')
  const v = value as Record<string, unknown>
  if (Object.keys(v).some(k => !['action', 'email', 'password', 'newEmail', 'confirmEmail'].includes(k))) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Unsupported operator fields')
  if (!['bootstrap', 'create', 'list', 'password', 'email', 'remove'].includes(String(v.action))) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Invalid operator action')
  const email = (key: string) => {
    const item = v[key]
    if (typeof item !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item) || item.length > 254) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Invalid operator email')
    return item.trim().toLowerCase()
  }
  const result: AdminCommand = { action: v.action as AdminCommand['action'] }
  if (result.action === 'list') return result
  result.email = email('email')
  if (result.action === 'remove') {
    result.confirmEmail = email('confirmEmail')
    if (result.email !== result.confirmEmail) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Deletion confirmation does not match')
    return result
  }
  if (typeof v.password !== 'string' || v.password.length < 12 || v.password.length > 256 || /[\r\n\0]/.test(v.password)) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Password must contain 12–256 characters')
  result.password = v.password
  if (result.action === 'email') {
    result.newEmail = email('newEmail')
    result.confirmEmail = email('confirmEmail')
    if (result.email === result.newEmail || result.confirmEmail !== result.email) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Invalid account replacement confirmation')
  }
  return result
}

/** Local operator only. No HTTP endpoint and no credentials in process args/env. */
export async function executeAdminCommand({ container }: ExecArgs, command: AdminCommand) {
  const users = container.resolve(Modules.USER)
  const auth = container.resolve(Modules.AUTH)
  const locking = container.resolve(Modules.LOCKING)
  return await locking.execute('starter-admin-accounts', async () => {
    const [current, count] = await users.listAndCountUsers({}, { take: 1000, select: ['id', 'email'] })
    if (command.action === 'list') return { users: current.map(u => ({ id: u.id, email: u.email })), count }
    if (command.action === 'bootstrap' && count > 0) {
      const pending = current.find(u => u.email === command.email)
      if (pending) {
        const identity = await auth.authenticate('emailpass', { body: { email: command.email!, password: command.password! } })
        if (!identity.success || !identity.authIdentity) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Existing administrator verification failed; password was not changed')
        if (!identity.authIdentity.app_metadata?.user_id && !identity.authIdentity.app_metadata?.customer_id) {
          await auth.updateAuthIdentities({ id: identity.authIdentity.id, app_metadata: { ...identity.authIdentity.app_metadata, user_id: pending.id } })
        }
      }
      return { status: 'existing', email: current[0]?.email, count }
    }
    const find = async (email: string) => (await users.listUsers({ email }, { take: 1 }))[0]
    const existing = await find(command.email!)
    if (command.action === 'password') {
      if (!existing) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Administrator not found')
      // User.email can be edited independently of emailpass entity_id. Never
      // reset an unrelated customer's/provider identity after such an edit.
      const providers = await auth.listProviderIdentities({ provider: 'emailpass', entity_id: command.email }, { take: 2, select: ['auth_identity_id'] })
      const identityId = providers[0]?.auth_identity_id
      if (providers.length !== 1 || !identityId) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Administrator login identity not found')
      const identity = await auth.retrieveAuthIdentity(identityId, { select: ['id', 'app_metadata'] })
      if (identity.app_metadata?.user_id !== existing.id) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Administrator login identity mismatch')
      const updated = await auth.updateProvider('emailpass', { entity_id: command.email, password: command.password! })
      if (!updated.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Password update failed')
      const verified = await auth.authenticate('emailpass', { body: { email: command.email!, password: command.password! } })
      if (!verified.success || verified.authIdentity?.app_metadata?.user_id !== existing.id) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Password verification failed')
      return { status: 'password-updated', email: command.email }
    }
    if (command.action === 'remove') {
      if (!existing) return { status: 'absent', email: command.email }
      if (count <= 1) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Cannot remove the last administrator')
      await removeUserAccountWorkflow(container).run({ input: { userId: existing.id } })
      return { status: 'removed', email: command.email }
    }
    const target = command.action === 'email' ? command.newEmail! : command.email!
    if (command.action === 'email' && !existing) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Original administrator not found')
    let user = await find(target)
    if (user && command.action !== 'email') return { status: 'existing', email: target }
    if (!user) {
      // Native register resumes an unbound identity only when its password matches.
      const registered = await auth.register('emailpass', { body: { email: target, password: command.password! } })
      if (!registered.success || !registered.authIdentity) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Identity registration failed')
      if (registered.authIdentity.app_metadata?.user_id) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Identity is already bound')
      const { result } = await createUsersWorkflow(container).run({ input: { users: [{ email: target }] } })
      user = result[0]
      if (!user) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'User creation failed')
      await auth.updateAuthIdentities({ id: registered.authIdentity.id, app_metadata: { ...registered.authIdentity.app_metadata, user_id: user.id } })
    }
    const verified = await auth.authenticate('emailpass', { body: { email: target, password: command.password! } })
    if (!verified.success || verified.authIdentity?.app_metadata?.user_id !== user.id) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'New administrator verification failed')
    if (command.action === 'email') {
      // New access is verified before removing the old native account.
      await removeUserAccountWorkflow(container).run({ input: { userId: existing!.id } })
    }
    return { status: command.action === 'email' ? 'replaced' : 'created', email: target }
  }, { timeout: 30 })
}

export default async function manageAdmin(args: ExecArgs): Promise<void> {
  const logger = args.container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const input = readFileSync(0, 'utf8')
    if (Buffer.byteLength(input) > 8192) throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Operator request too large')
    const result = await executeAdminCommand(args, parseAdminCommand(JSON.parse(input)))
    logger.info(`ADMIN_RESULT ${JSON.stringify(result)}`)
  } catch {
    // Native Auth errors can contain input; do not serialize them or their causes.
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'Admin operation failed. Check action, account, password policy and confirmation; no credentials are logged.')
  }
}
