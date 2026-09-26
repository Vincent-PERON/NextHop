import type { HttpContext } from '@adonisjs/core/http'
import AuditLog from '#models/audit_log'

/** Journal d'audit : réservé aux super-utilisateurs (route protégée par le middleware `superuser`). */
export default class AuditLogsController {
  async index({ request }: HttpContext) {
    const { page = 1, per_page = 50, entity_type, entity_id, action } = request.qs()
    const query = AuditLog.query().preload('user', (q) => q.select('id', 'email')).orderBy('id', 'desc')
    if (entity_type) query.where('entity_type', String(entity_type))
    if (entity_id) query.where('entity_id', Number(entity_id))
    if (action) query.where('action', String(action))
    const result = await query.paginate(Math.max(Number(page) || 1, 1), Math.min(Number(per_page) || 50, 200))
    return {
      data: result.all().map((l) => ({ ...l.serialize(), user: l.user?.email ?? null })),
      meta: result.getMeta(),
    }
  }
}
