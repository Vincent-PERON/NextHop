import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import { userCreateValidator, userUpdateValidator } from '#validators/iam'
import { audit, diffOf } from '#services/audit'
import { escapeLike } from '#services/text'
import { existingIds, pageParams } from '#services/iam'
import { DEFAULT_ADMIN_PASSWORD } from '#services/default_admin'
import { conflict, unprocessable } from '#exceptions/unprocessable'

const present = (u: User) => {
  const groups = u.groups ?? []
  return {
    ...u.serialize(),
    groups: groups.map((g) => ({ id: g.id, name: g.name })),
    group_ids: groups.map((g) => g.id),
    permission_ids: (u.permissions ?? []).map((p) => p.id),
  }
}

/** Gestion des comptes : réservée aux super-utilisateurs (middleware de route). */
export default class UsersController {
  private async snapshot(u: User) {
    await u.load((l) => l.load('groups').load('permissions'))
    return {
      email: u.email,
      first_name: u.firstName,
      last_name: u.lastName,
      is_active: u.isActive,
      is_superuser: u.isSuperuser,
      group_ids: u.groups.map((g) => g.id).sort((a, b) => a - b),
      permission_ids: u.permissions.map((p) => p.id).sort((a, b) => a - b),
    }
  }

  private checkPassword(password: string | undefined, email: string) {
    if (!password) return
    if (password === DEFAULT_ADMIN_PASSWORD || password.toLowerCase() === email.toLowerCase()) {
      unprocessable("Ce mot de passe est trop prévisible : il ne doit être ni le mot de passe par défaut ni l'adresse e-mail.")
    }
  }

  async index({ request }: HttpContext) {
    const { page, perPage, q, desc, sort } = pageParams(request.qs())
    const query = User.query().preload('groups').preload('permissions')
    if (q) {
      const like = `%${escapeLike(q)}%`
      query.where((w) => w.whereILike('email', like).orWhereILike('first_name', like).orWhereILike('last_name', like))
    }
    const groupId = Number(request.input('group_id'))
    if (groupId) query.whereIn('id', db.from('user_groups').where('group_id', groupId).select('user_id'))
    const active = request.input('is_active')
    if (active === 'true' || active === 'false') query.where('is_active', active === 'true')
    const col = ['email', 'first_name', 'last_name', 'created_at'].includes(sort) ? sort : 'email'
    const result = await query.orderBy(col, desc ? 'desc' : 'asc').paginate(page, perPage)
    return { data: result.all().map(present), meta: result.getMeta() }
  }

  async show({ params }: HttpContext) {
    const user = await User.query().where('id', params.id).preload('groups').preload('permissions').firstOrFail()
    return present(user)
  }

  async store(ctx: HttpContext) {
    const p = await ctx.request.validateUsing(userCreateValidator)
    const email = p.email.toLowerCase()
    this.checkPassword(p.password, email)
    const groupIds = await existingIds(Group, p.groupIds, 'Groupe')
    const permIds = await existingIds(ObjectPermission, p.permissionIds, 'Autorisation')

    const user = await User.create({
      email,
      password: p.password,
      firstName: p.firstName ?? null,
      lastName: p.lastName ?? null,
      isActive: p.isActive ?? true,
      isSuperuser: p.isSuperuser ?? false,
      mustChangeCredentials: true, // le mot de passe fixé par l'administrateur doit être remplacé à la première connexion
    })
    if (groupIds?.length) await user.related('groups').sync(groupIds)
    if (permIds?.length) await user.related('permissions').sync(permIds)
    await audit(ctx, 'create', 'user', user.id, { label: user.email, values: await this.snapshot(user) })
    ctx.response.status(201)
    return present(await User.query().where('id', user.id).preload('groups').preload('permissions').firstOrFail())
  }

  async update(ctx: HttpContext) {
    const user = await User.findOrFail(ctx.params.id)
    const p = await ctx.request.validateUsing(userUpdateValidator)
    const self = user.id === ctx.auth.user!.id
    const isActive = p.isActive ?? user.isActive
    const isSuperuser = p.isSuperuser ?? user.isSuperuser
    // Garde-fou : un super-utilisateur ne peut pas se verrouiller lui-même (il en reste donc toujours au moins un actif)
    if (self && !isActive) return unprocessable('Vous ne pouvez pas désactiver votre propre compte.')
    if (self && !isSuperuser) return unprocessable('Vous ne pouvez pas vous retirer le statut de super-utilisateur.')
    const email = p.email.toLowerCase()
    this.checkPassword(p.password, email)
    const groupIds = await existingIds(Group, p.groupIds, 'Groupe')
    const permIds = await existingIds(ObjectPermission, p.permissionIds, 'Autorisation')

    const before = await this.snapshot(user)
    user.merge({ email, firstName: p.firstName ?? null, lastName: p.lastName ?? null, isActive, isSuperuser })
    if (p.password) {
      user.password = p.password
      user.mustChangeCredentials = true
    }
    await user.save()
    if (groupIds) await user.related('groups').sync(groupIds)
    if (permIds) await user.related('permissions').sync(permIds)
    const after = await this.snapshot(user)
    const diff = diffOf(before, after)
    if (p.password) diff.password_changed = [false, true]
    await audit(ctx, 'update', 'user', user.id, { label: user.email, diff })
    return present(await User.query().where('id', user.id).preload('groups').preload('permissions').firstOrFail())
  }

  async destroy(ctx: HttpContext) {
    const user = await User.findOrFail(ctx.params.id)
    if (user.id === ctx.auth.user!.id) return conflict('Vous ne pouvez pas supprimer votre propre compte.')
    const values = await this.snapshot(user)
    await user.delete()
    await audit(ctx, 'delete', 'user', user.id, { label: user.email, values })
    return ctx.response.noContent()
  }
}
