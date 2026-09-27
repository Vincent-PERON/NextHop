import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'
import hash from '@adonisjs/core/services/hash'
import { errors as limiterErrors } from '@adonisjs/limiter'
import { errors as authErrors } from '@adonisjs/auth'
import User from '#models/user'
import { loginValidator, changeCredentialsValidator } from '#validators/auth'
import { audit } from '#services/audit'
import { DEFAULT_ADMIN_EMAIL, DEFAULT_ADMIN_PASSWORD } from '#services/default_admin'
import { unprocessable } from '#exceptions/unprocessable'
import { presentUser } from '#services/auth_presenter'

const loginLimiter = limiter.use({ requests: 5, duration: '15 mins', blockDuration: '30 mins' })

const present = presentUser

export default class AuthController {
  async login(ctx: HttpContext) {
    const { email, password } = await ctx.request.validateUsing(loginValidator)
    const key = `login_${ctx.request.ip()}_${email.toLowerCase()}`

    // Seuls les échecs consomment le quota ; un succès le remet à zéro.
    let user: User
    try {
      const [error, result] = await loginLimiter.penalize(key, () => User.verifyCredentials(email, password))
      if (error) throw error
      user = result
    } catch (e) {
      if (e instanceof limiterErrors.E_TOO_MANY_REQUESTS) {
        return ctx.response.tooManyRequests({ message: 'Trop de tentatives. Réessayez plus tard.' })
      }
      if (e instanceof authErrors.E_INVALID_CREDENTIALS) {
        return ctx.response.badRequest({ message: 'Identifiants invalides.' })
      }
      throw e
    }
    // Compte désactivé : même réponse qu'un mauvais mot de passe (aucune information sur l'état du compte)
    if (!user.isActive) return ctx.response.badRequest({ message: 'Identifiants invalides.' })
    await loginLimiter.delete(key)
    await ctx.auth.use('web').login(user)
    await audit(ctx, 'login', 'user', user.id)
    return present(ctx, user)
  }

  async logout(ctx: HttpContext) {
    await audit(ctx, 'logout', 'user', ctx.auth.user!.id)
    await ctx.auth.use('web').logout()
    return ctx.response.noContent()
  }

  async me(ctx: HttpContext) {
    return present(ctx, ctx.auth.getUserOrFail())
  }

  /** Change le mot de passe (et l'e-mail). Obligatoire, avec e-mail, à la première connexion. */
  async changeCredentials(ctx: HttpContext) {
    const user = ctx.auth.getUserOrFail()
    const { current_password, new_password, new_email } = await ctx.request.validateUsing(changeCredentialsValidator)

    // Après une réinitialisation par un administrateur (ou une création de compte), l'utilisateur vient de
    // prouver qu'il connaît ce mot de passe en se connectant à l'instant : le lui redemander ici n'apporte
    // aucune sécurité supplémentaire et ne fait que provoquer des erreurs de saisie (confusion entre « mot de
    // passe actuel » et « nouveau mot de passe »). On ne l'exige donc que pour un changement volontaire,
    // depuis « Mon compte », où il protège contre une session dérobée.
    if (!user.mustChangeCredentials) {
      if (!current_password) return unprocessable('Le mot de passe actuel est requis.')
      if (!(await hash.verify(user.password, current_password))) {
        return ctx.response.badRequest({ message: 'Mot de passe actuel incorrect.' })
      }
    }
    if (new_password === current_password || new_password === DEFAULT_ADMIN_PASSWORD) {
      return unprocessable('Le nouveau mot de passe doit être différent du mot de passe actuel et du mot de passe par défaut.')
    }

    const email = new_email?.toLowerCase()
    if (user.mustChangeCredentials && user.email === DEFAULT_ADMIN_EMAIL) {
      if (!email) return unprocessable('Une nouvelle adresse e-mail est requise à la première connexion.')
      if (email === DEFAULT_ADMIN_EMAIL) return unprocessable("L'adresse e-mail doit être différente de celle par défaut.")
    }

    user.password = new_password
    if (email) user.email = email
    user.mustChangeCredentials = false
    await user.save() // unicité de l'e-mail garantie par la base (409 si doublon)

    // Rotation de session après changement d'identifiants
    await ctx.auth.use('web').login(user)
    await audit(ctx, 'update', 'user', user.id, { password: true, email_changed: !!email })
    return present(ctx, user)
  }
}
