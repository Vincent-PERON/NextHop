import type { HttpContext } from '@adonisjs/core/http'
import AuditLog from '#models/audit_log'

const SENSITIVE = /password|secret|token|community/i

function scrub(data: Record<string, unknown> | undefined) {
  if (!data) return null
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(data)) out[k] = SENSITIVE.test(k) ? '[masqué]' : typeof v === 'bigint' ? v.toString() : v
  return out
}

export async function audit(
  ctx: HttpContext,
  action: 'create' | 'update' | 'delete' | 'scan' | 'login' | 'logout' | 'import',
  entityType: string,
  entityId: number | null,
  changes?: Record<string, unknown>,
  subnetId: number | null = null
) {
  await AuditLog.create({
    // juste après login(), `ctx.auth.user` n'est pas encore renseigné : on lit l'utilisateur du garde directement
    userId: ctx.auth.user?.id ?? ctx.auth.use('web').user?.id ?? null,
    action,
    entityType,
    entityId,
    subnetId,
    changes: scrub(changes),
    ip: ctx.request.ip(),
  })
}

/** Différences avant → après (clé par clé, comparaison JSON). */
export function diffOf(before: Record<string, unknown>, after: Record<string, unknown>) {
  const diff: Record<string, [unknown, unknown]> = {}
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) diff[k] = [before[k] ?? null, after[k] ?? null]
  }
  return diff
}
