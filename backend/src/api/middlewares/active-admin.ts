import type { AuthContext, MedusaRequest, MedusaResponse, MedusaNextFunction } from '@medusajs/framework/http'
import { MedusaError, Modules } from '@medusajs/framework/utils'
/** Native JWT verification does not check whether its user was deleted. No custom tokens or auth store. */
export async function ensureActiveAdmin(req: MedusaRequest & { auth_context?: AuthContext }, res: MedusaResponse, next: MedusaNextFunction) {
  const context = req.auth_context
  if (context?.actor_type !== 'user' || !context.actor_id) { next(); return }
  try { await req.scope.resolve(Modules.USER).retrieveUser(context.actor_id); next() }
  catch (error) {
    if (error instanceof MedusaError && error.type === MedusaError.Types.NOT_FOUND) res.status(401).json({ message: 'Unauthorized' })
    else res.status(503).json({ message: 'Admin identity service unavailable' })
  }
}
