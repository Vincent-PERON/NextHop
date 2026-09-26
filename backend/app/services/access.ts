import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import ObjectPermission from '#models/object_permission'
import type User from '#models/user'
import { forbidden } from '#exceptions/unprocessable'
import { OBJECT_TYPES, TYPE_BY_KEY, actionsOf, applyConstraints, matchesConstraints, normalizeConstraints, type ConstraintSet } from '#services/permissions'

/** Droit accordé sur (action, type) : `sets` = null → sans restriction, sinon liste de contraintes (OU). */
export interface Grant {
  sets: ConstraintSet[] | null
}

interface LoadedPermission {
  objectTypes: string[]
  actions: string[]
  constraints: unknown
}

/** Droits effectifs d'un utilisateur : autorisations directes + celles de ses groupes (activées uniquement). */
export class Access {
  constructor(
    readonly user: User,
    private permissions: LoadedPermission[]
  ) {}

  grant(action: string, type: string): Grant | null {
    if (this.user.isSuperuser) return { sets: null }
    const def = TYPE_BY_KEY.get(type)
    if (!def) return null
    // lecture seule par défaut pour tout utilisateur actif
    if (action === 'view' && def.baseline) return { sets: null }
    // action non attribuable sur ce type (même si une ancienne autorisation la mentionne) : super-utilisateur seul
    if (!actionsOf(def).includes(action)) return null
    const sets: ConstraintSet[] = []
    let found = false
    for (const p of this.permissions) {
      if (!p.objectTypes.includes(type) || !p.actions.includes(action)) continue
      found = true
      const cs = normalizeConstraints(p.constraints)
      if (cs === null) return { sets: null }
      sets.push(...cs)
    }
    return found ? { sets } : null
  }

  can(action: string, type: string) {
    return this.grant(action, type) !== null
  }

  /** Résumé pour l'interface : type → actions effectives, lecture par défaut incluse (contraintes non détaillées). */
  summary(): Record<string, string[]> {
    const out: Record<string, string[]> = {}
    for (const def of OBJECT_TYPES) {
      const actions = ['view', ...actionsOf(def)].filter((a, i, all) => all.indexOf(a) === i && this.can(a, def.key))
      if (actions.length) out[def.key] = actions
    }
    return out
  }
}

/** Droits d'un utilisateur donné (hors requête : ex. juste après l'ouverture de session). */
export async function loadAccess(user: User): Promise<Access> {
  if (user.isSuperuser) return new Access(user, [])
  const viaGroups = db
    .from('group_permissions')
    .whereIn('group_id', db.from('user_groups').where('user_id', user.id).select('group_id'))
    .select('permission_id')
  const viaUser = db.from('user_permissions').where('user_id', user.id).select('permission_id')
  const rows = await ObjectPermission.query()
    .where('enabled', true)
    .where((q) => q.whereIn('id', viaGroups).orWhereIn('id', viaUser))
  return new Access(
    user,
    rows.map((r) => ({ objectTypes: r.objectTypes ?? [], actions: r.actions ?? [], constraints: r.constraints }))
  )
}

const cache = new WeakMap<HttpContext, Promise<Access>>()

/** Droits de l'utilisateur de la requête (chargés une seule fois par requête). */
export function accessFor(ctx: HttpContext): Promise<Access> {
  let p = cache.get(ctx)
  if (!p) {
    p = loadAccess(ctx.auth.getUserOrFail())
    cache.set(ctx, p)
  }
  return p
}

/** Exige (action, type) ; lève 403 sinon. Renvoie les contraintes à appliquer. */
export async function authorize(ctx: HttpContext, action: string, type: string): Promise<Grant> {
  const g = (await accessFor(ctx)).grant(action, type)
  if (!g) return forbidden()
  return g
}

/** Restreint une requête aux objets autorisés. */
export const scope = <Q>(query: Q, table: string, type: string, grant: Grant): Q => applyConstraints(query, table, type, grant.sets)

/** L'objet décrit par `get` (colonne → valeur) est-il couvert par le droit ? */
export const permits = (grant: Grant, type: string, get: (column: string) => unknown) => matchesConstraints(grant.sets, type, get)

/** Exige que l'objet soit couvert par le droit (création / modification hors périmètre → 403). */
export function assertPermits(grant: Grant, type: string, get: (column: string) => unknown) {
  if (!permits(grant, type, get)) forbidden("Cet objet est en dehors du périmètre de votre autorisation.")
}

export async function requireSuperuser(ctx: HttpContext) {
  if (!ctx.auth.getUserOrFail().isSuperuser) forbidden("Cette action est réservée aux super-utilisateurs.")
}

/**
 * Charge un objet par id dans le périmètre autorisé pour `action`.
 * Hors périmètre : 403 si l'utilisateur peut de toute façon consulter l'objet (lecture par défaut), sinon 404.
 */
export async function findScoped<M extends { table: string; query: () => any }>(
  ctx: HttpContext,
  model: M,
  type: string,
  action: string,
  id: number | string
): Promise<any> {
  const grant = await authorize(ctx, action, type)
  ;(model as any).boot?.()
  const find = (g: Grant) => scope(model.query(), model.table, type, g).where(`${model.table}.id`, id)
  const row = await find(grant).first()
  if (row) return row
  const view = action === 'view' ? null : (await accessFor(ctx)).grant('view', type)
  if (view && (await find(view).first())) forbidden("Cet objet est en dehors du périmètre de votre autorisation.")
  return find(grant).firstOrFail()
}
