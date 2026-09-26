import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { requireSuperuser } from '#services/access'

/** Réserve une route aux super-utilisateurs (gestion des comptes, groupes, autorisations, SMTP). */
export default class SuperuserMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    await requireSuperuser(ctx)
    return next()
  }
}
