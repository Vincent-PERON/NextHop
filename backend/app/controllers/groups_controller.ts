import type { HttpContext } from '@adonisjs/core/http'
import Group from '#models/group'
import User from '#models/user'
import ObjectPermission from '#models/object_permission'
import { groupValidator } from '#validators/iam'
import { audit, diffOf } from '#services/audit'
import { escapeLike } from '#services/text'
import { existingIds, pageParams } from '#services/iam'
import { conflict } from '#exceptions/unprocessable'

const present = (g: Group) => ({
  ...g.serialize(),
  users_count: Number(g.$extras.users_count ?? g.users?.length ?? 0),
  permissions_count: Number(g.$extras.permissions_count ?? g.permissions?.length ?? 0),
  user_ids: (g.users ?? []).map((u) => u.id),
  permission_ids: (g.permissions ?? []).map((p) => p.id),
})

/** Gestion des groupes : réservée aux super-utilisateurs (middleware de route). */
export default class GroupsController {
  private async snapshot(g: Group) {
    await g.load((l) => l.load('users').load('permissions'))
    return {
      name: g.name,
      description: g.description,
      user_ids: g.users.map((u) => u.id).sort((a, b) => a - b),
      permission_ids: g.permissions.map((p) => p.id).sort((a, b) => a - b),
    }
  }

  async index({ request }: HttpContext) {
    const { page, perPage, q, desc, sort } = pageParams(request.qs())
    const query = Group.query().withCount('users', (c) => c.as('users_count')).withCount('permissions', (c) => c.as('permissions_count'))
    if (q) query.whereILike('name', `%${escapeLike(q)}%`)
    const col = ['name', 'created_at'].includes(sort) ? sort : 'name'
    const result = await query.orderBy(col, desc ? 'desc' : 'asc').paginate(page, perPage)
    return { data: result.all().map(present), meta: result.getMeta() }
  }

  async show({ params }: HttpContext) {
    return present(await Group.query().where('id', params.id).preload('users').preload('permissions').firstOrFail())
  }

  async store(ctx: HttpContext) {
    const p = await ctx.request.validateUsing(groupValidator)
    const userIds = await existingIds(User, p.userIds, 'Utilisateur')
    const permIds = await existingIds(ObjectPermission, p.permissionIds, 'Autorisation')
    const group = await Group.create({ name: p.name, description: p.description ?? null })
    if (userIds?.length) await group.related('users').sync(userIds)
    if (permIds?.length) await group.related('permissions').sync(permIds)
    await audit(ctx, 'create', 'group', group.id, { label: group.name, values: await this.snapshot(group) })
    ctx.response.status(201)
    return present(await Group.query().where('id', group.id).preload('users').preload('permissions').firstOrFail())
  }

  async update(ctx: HttpContext) {
    const group = await Group.findOrFail(ctx.params.id)
    const p = await ctx.request.validateUsing(groupValidator)
    const userIds = await existingIds(User, p.userIds, 'Utilisateur')
    const permIds = await existingIds(ObjectPermission, p.permissionIds, 'Autorisation')
    const before = await this.snapshot(group)
    group.merge({ name: p.name, description: p.description ?? null })
    await group.save()
    if (userIds) await group.related('users').sync(userIds)
    if (permIds) await group.related('permissions').sync(permIds)
    const diff = diffOf(before, await this.snapshot(group))
    await audit(ctx, 'update', 'group', group.id, { label: group.name, diff })
    return present(await Group.query().where('id', group.id).preload('users').preload('permissions').firstOrFail())
  }

  async destroy(ctx: HttpContext) {
    const group = await Group.findOrFail(ctx.params.id)
    const values = await this.snapshot(group)
    if (values.user_ids.length) return conflict(`Ce groupe contient encore ${values.user_ids.length} utilisateur(s) : retirez-les d'abord.`)
    await group.delete()
    await audit(ctx, 'delete', 'group', group.id, { label: group.name, values })
    return ctx.response.noContent()
  }
}
