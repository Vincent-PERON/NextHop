import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/** Bloque toute l'API tant que les identifiants par défaut n'ont pas été remplacés. */
export default class CredentialsMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    if (ctx.auth.user?.mustChangeCredentials) {
      return ctx.response.status(403).send({
        message: 'Vous devez d\'abord changer votre adresse e-mail et votre mot de passe.',
        code: 'E_CREDENTIALS_CHANGE_REQUIRED',
      })
    }
    return next()
  }
}
