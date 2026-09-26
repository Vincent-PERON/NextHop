import type { HttpContext } from '@adonisjs/core/http'
import ObjectPermission from '#models/object_permission'
import Group from '#models/group'
import User from '#models/user'
import { permissionValidator } from '#validators/iam'
import { audit, diffOf } from '#services/audit'
import { escapeLike } from '#services/text'
import { existingIds, pageParams } from '#services/iam'
import { unprocessable } from '#exceptions/unprocessable'
import { BASE_ACTIONS, BASE_ACTION_LABELS, OBJECT_TYPES, TYPE_BY_KEY, actionsOf, isGrantable, validateConstraints } from '#services/permissions'

const present = (p: ObjectPermission) => ({
  ...p.serialize(),
  groups: (p.groups ?? []).map((g) => ({ id: g.id, name: g.name })),
  users: (p.users ?? []).map((u) => ({ id: u.id, email: u.email })),
  group_ids: (p.groups ?? []).map((g) => g.id),
  user_ids: (p.users ?? []).map((u) => u.id),
})

/** Gestion des autorisations (types d'objets × actions × contraintes) : réservée aux super-utilisateurs. */
export default class ObjectPermissionsController {
  /** Référentiel affiché par le formulaire : uniquement les types attribuables et leurs actions attribuables. */
  types() {
    return {
      base_actions: BASE_ACTIONS.map((key) => ({ key, label: BASE_ACTION_LABELS[key] })),
      // consultation accordée à tous : rappelée dans le formulaire
      baseline: OBJECT_TYPES.filter((t) => t.baseline).map((t) => ({ key: t.key, label: t.label })),
      types: OBJECT_TYPES.filter(isGrantable).map((t) => ({
        key: t.key,
        label: t.label,
        group: t.group,
        actions: actionsOf(t),
        extra_actions: t.extraActions ?? [],
        constraint_fields: t.constraintFields,
      })),
    }
  }

  private async snapshot(p: ObjectPermission) {
    await p.load((l) => l.load('groups').load('users'))
    return {
      name: p.name,
      description: p.description,
      enabled: p.enabled,
      object_types: p.objectTypes,
      actions: p.actions,
      constraints: p.constraints ?? null,
      group_ids: p.groups.map((g) => g.id).sort((a, b) => a - b),
      user_ids: p.users.map((u) => u.id).sort((a, b) => a - b),
    }
  }

  /** Types, actions et contraintes doivent tous provenir du référentiel. */
  private validate(p: { objectTypes: string[]; actions: string[]; constraints?: unknown }) {
    const types = [...new Set(p.objectTypes)]
    const unknownType = types.find((t) => !isGrantable(TYPE_BY_KEY.get(t)))
    if (unknownType) unprocessable(`Type d'objet inconnu ou non attribuable : « ${unknownType} ».`)
    const actions = [...new Set(p.actions)]
    const valid = new Set(types.flatMap((t) => actionsOf(TYPE_BY_KEY.get(t)!)))
    const badAction = actions.find((a) => !valid.has(a))
    if (badAction) unprocessable(`L'action « ${badAction} » ne s'applique à aucun des types d'objets choisis.`)
    const constraints = p.constraints === undefined ? null : p.constraints
    const problem = validateConstraints(constraints, types)
    if (problem) unprocessable(problem)
    return { types, actions, constraints }
  }

  async index({ request }: HttpContext) {
    const { page, perPage, q, desc, sort } = pageParams(request.qs())
    const query = ObjectPermission.query().preload('groups').preload('users')
    if (q) {
      const like = `%${escapeLike(q)}%`
      query.where((w) => w.whereILike('name', like).orWhereILike('description', like))
    }
    const col = ['name', 'enabled', 'created_at'].includes(sort) ? sort : 'name'
    const result = await query.orderBy(col, desc ? 'desc' : 'asc').paginate(page, perPage)
    return { data: result.all().map(present), meta: result.getMeta() }
  }

  async show({ params }: HttpContext) {
    return present(await ObjectPermission.query().where('id', params.id).preload('groups').preload('users').firstOrFail())
  }

  async store(ctx: HttpContext) {
    const p = await ctx.request.validateUsing(permissionValidator)
    const { types, actions, constraints } = this.validate(p)
    const groupIds = await existingIds(Group, p.groupIds, 'Groupe')
    const userIds = await existingIds(User, p.userIds, 'Utilisateur')
    const perm = await ObjectPermission.create({
      name: p.name,
      description: p.description ?? null,
      enabled: p.enabled ?? true,
      objectTypes: types,
      actions,
      constraints,
    })
    if (groupIds?.length) await perm.related('groups').sync(groupIds)
    if (userIds?.length) await perm.related('users').sync(userIds)
    await audit(ctx, 'create', 'object_permission', perm.id, { label: perm.name, values: await this.snapshot(perm) })
    ctx.response.status(201)
    return present(await ObjectPermission.query().where('id', perm.id).preload('groups').preload('users').firstOrFail())
  }

  async update(ctx: HttpContext) {
    const perm = await ObjectPermission.findOrFail(ctx.params.id)
    const p = await ctx.request.validateUsing(permissionValidator)
    const { types, actions, constraints } = this.validate(p)
    const groupIds = await existingIds(Group, p.groupIds, 'Groupe')
    const userIds = await existingIds(User, p.userIds, 'Utilisateur')
    const before = await this.snapshot(perm)
    perm.merge({ name: p.name, description: p.description ?? null, enabled: p.enabled ?? true, objectTypes: types, actions, constraints })
    await perm.save()
    if (groupIds) await perm.related('groups').sync(groupIds)
    if (userIds) await perm.related('users').sync(userIds)
    await audit(ctx, 'update', 'object_permission', perm.id, { label: perm.name, diff: diffOf(before, await this.snapshot(perm)) })
    return present(await ObjectPermission.query().where('id', perm.id).preload('groups').preload('users').firstOrFail())
  }

  async destroy(ctx: HttpContext) {
    const perm = await ObjectPermission.findOrFail(ctx.params.id)
    const values = await this.snapshot(perm)
    await perm.delete()
    await audit(ctx, 'delete', 'object_permission', perm.id, { label: perm.name, values })
    return ctx.response.noContent()
  }
}
