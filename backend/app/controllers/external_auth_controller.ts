import { randomBytes } from 'node:crypto'
import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'
import { errors as limiterErrors } from '@adonisjs/limiter'
import app from '@adonisjs/core/services/app'
import encryption from '@adonisjs/core/services/encryption'
import logger from '@adonisjs/core/services/logger'
import AuthProvider, { type LdapConfig, type ProviderType } from '#models/auth_provider'
import type User from '#models/user'
import { ldapLoginValidator, ssoExchangeValidator } from '#validators/auth_provider'
import { ExternalAuthError, type ExternalAuthCode } from '#services/external_auth'
import { ldapAuthenticate } from '#services/ldap_service'
import { oidcComplete, oidcStart, type FlowState, type OidcProvider, type OidcType } from '#services/oidc_service'
import { consumeTicket, createTicket, resolveExternalUser } from '#services/external_login'
import { presentUser } from '#services/auth_presenter'
import { audit } from '#services/audit'
import { hasFeature } from '#services/license'

const FLOW_COOKIE = 'ipam_sso'
const FLOW_COOKIE_PATH = '/api/auth/sso'
// Le cookie de session est SameSite=Strict : il n'est pas envoyé au retour d'un fournisseur externe. Ce cookie de flux
// (chiffré, Lax, 10 min, limité à /api/auth/sso) porte donc state / nonce / PKCE, puis le secret de liaison du billet.
const cookieOptions = { httpOnly: true, sameSite: 'lax' as const, secure: app.inProduction, path: FLOW_COOKIE_PATH, maxAge: '10m' }

interface FlowCookie extends Partial<FlowState> {
  type: OidcType
  binding: string
}

const ipLimiter = limiter.use({ requests: 30, duration: '15 mins', blockDuration: '30 mins' })
const userLimiter = limiter.use({ requests: 5, duration: '15 mins', blockDuration: '30 mins' })

const isOidc = (t: string): t is OidcType => t === 'microsoft' || t === 'google'

async function enabledProvider(type: ProviderType) {
  if (!(await hasFeature('ldap_sso'))) return null
  const p = await AuthProvider.query().where('type', type).where('enabled', true).first()
  if (!p || !p.secretEnc) return null
  const secret = encryption.decrypt<string>(p.secretEnc)
  return secret === null ? null : { row: p, secret }
}

const loginRedirect = (ctx: HttpContext, code: ExternalAuthCode) => {
  ctx.response.clearCookie(FLOW_COOKIE, { path: FLOW_COOKIE_PATH })
  return ctx.response.redirect().toPath(`/login?sso_error=${code}`)
}

async function startSession(ctx: HttpContext, user: User, source: string) {
  await ctx.auth.use('web').login(user)
  await audit(ctx, 'login', 'user', user.id, { label: user.email, source })
  return presentUser(ctx, user)
}

export default class ExternalAuthController {
  /** Boutons de la page de connexion : seuls le type et le libellé des fournisseurs actifs sont publics. */
  async providers() {
    if (!(await hasFeature('ldap_sso'))) return []
    const rows = await AuthProvider.query().where('enabled', true).whereNotNull('secret_enc').orderBy('id')
    return rows.map((r) => ({ type: r.type, label: r.label }))
  }

  /** Connexion par annuaire LDAP (identifiant + mot de passe). */
  async ldapLogin(ctx: HttpContext) {
    const { username, password } = await ctx.request.validateUsing(ldapLoginValidator)
    const provider = await enabledProvider('ldap')
    if (!provider) return ctx.response.badRequest({ message: 'Identifiants invalides.' })

    const ipKey = `ldap_ip_${ctx.request.ip()}`
    const userKey = `ldap_${ctx.request.ip()}_${username.toLowerCase()}`
    // Seuls les échecs d'identifiants consomment le quota (pas les pannes d'annuaire) ; un succès le remet à zéro.
    type Outcome = { identity: Awaited<ReturnType<typeof ldapAuthenticate>> } | { unavailable: true }
    try {
      const [e1, outcome] = await ipLimiter.penalize(ipKey, async (): Promise<Outcome> => {
        const [e2, r2] = await userLimiter.penalize(userKey, async (): Promise<Outcome> => {
          try {
            return { identity: await ldapAuthenticate(provider.row.config as LdapConfig, provider.secret, username, password) }
          } catch (e) {
            if (e instanceof ExternalAuthError && (e.code === 'unavailable' || e.code === 'no_email')) {
              logger.warn({ provider: 'ldap', code: e.code, detail: e.message }, 'Connexion LDAP impossible')
              if (e.code === 'unavailable') return { unavailable: true }
              throw e
            }
            throw e
          }
        })
        if (e2) throw e2
        return r2!
      })
      if (e1) throw e1
      if ('unavailable' in outcome!) return ctx.response.status(503).send({ message: "L'annuaire est momentanément indisponible." })

      const user = await resolveExternalUser(provider.row, outcome!.identity)
      await userLimiter.delete(userKey)
      await ipLimiter.delete(ipKey)
      return await startSession(ctx, user, 'ldap')
    } catch (e) {
      if (e instanceof limiterErrors.E_TOO_MANY_REQUESTS) return ctx.response.tooManyRequests({ message: 'Trop de tentatives. Réessayez plus tard.' })
      if (e instanceof ExternalAuthError) {
        if (e.code === 'not_provisioned') return ctx.response.forbidden({ message: "Aucun compte IPAM ne correspond à cet utilisateur : contactez un administrateur." })
        if (e.code === 'no_email') return ctx.response.forbidden({ message: "Votre compte d'annuaire n'a pas d'adresse e-mail : impossible de vous connecter." })
        return ctx.response.badRequest({ message: 'Identifiants invalides.' }) // invalide, compte désactivé… : même réponse
      }
      throw e
    }
  }

  /** Démarre la connexion Microsoft / Google : redirection vers le fournisseur. */
  async ssoStart(ctx: HttpContext) {
    const type = ctx.params.type as string
    if (!isOidc(type)) return ctx.response.notFound({ message: 'Fournisseur inconnu.' })
    const provider = await enabledProvider(type)
    if (!provider) return loginRedirect(ctx, 'disabled')
    try {
      const oidcProvider: OidcProvider = { type, config: provider.row.config as any, secret: provider.secret }
      const { url, flow } = await oidcStart(oidcProvider)
      const cookie: FlowCookie = { type, binding: randomBytes(32).toString('base64url'), ...flow }
      ctx.response.encryptedCookie(FLOW_COOKIE, cookie, cookieOptions)
      return ctx.response.redirect().toPath(url.toString())
    } catch (e) {
      logger.warn({ provider: type, detail: e instanceof Error ? e.message : String(e) }, 'Démarrage SSO impossible')
      return loginRedirect(ctx, 'unavailable')
    }
  }

  /**
   * Retour du fournisseur. Aucune session n'est créée ici (cookie Strict inopérant sur une navigation issue d'un autre site) :
   * un billet à usage unique est remis à la page /sso/complete, qui l'échange contre une session par un appel même site.
   */
  async ssoCallback(ctx: HttpContext) {
    const type = ctx.params.type as string
    if (!isOidc(type)) return ctx.response.notFound({ message: 'Fournisseur inconnu.' })
    const flow = ctx.request.encryptedCookie(FLOW_COOKIE) as FlowCookie | null
    if (!flow || flow.type !== type || !flow.state || !flow.nonce || !flow.verifier || !flow.binding) return loginRedirect(ctx, 'failed')
    if (ctx.request.input('error')) {
      logger.info({ provider: type, error: String(ctx.request.input('error')).slice(0, 60) }, 'Connexion SSO refusée par le fournisseur')
      return loginRedirect(ctx, 'denied')
    }
    const provider = await enabledProvider(type)
    if (!provider) return loginRedirect(ctx, 'disabled')

    try {
      const identity = await oidcComplete({ type, config: provider.row.config as any, secret: provider.secret }, ctx.request.parsedUrl.search ?? '', flow as FlowState)
      const user = await resolveExternalUser(provider.row, identity)
      const ticket = await createTicket(user.id, type, flow.binding)
      // le cookie ne garde plus que le secret de liaison nécessaire à l'échange
      ctx.response.encryptedCookie(FLOW_COOKIE, { type, binding: flow.binding }, cookieOptions)
      return ctx.response.redirect().toPath(`/sso/complete?ticket=${encodeURIComponent(ticket)}`)
    } catch (e) {
      const code = e instanceof ExternalAuthError ? e.code : 'failed'
      logger.warn({ provider: type, code, detail: e instanceof Error ? e.message : String(e) }, 'Connexion SSO refusée')
      // compte désactivé : message générique côté interface
      return loginRedirect(ctx, code === 'inactive' || code === 'no_email' ? 'denied' : code)
    }
  }

  /** Échange le billet (usage unique, lié au navigateur) contre une session. */
  async ssoExchange(ctx: HttpContext) {
    const { ticket } = await ctx.request.validateUsing(ssoExchangeValidator)
    const flow = ctx.request.encryptedCookie(FLOW_COOKIE) as { binding?: string } | null
    ctx.response.clearCookie(FLOW_COOKIE, { path: FLOW_COOKIE_PATH })
    if (!flow?.binding) return ctx.response.badRequest({ message: 'Lien de connexion expiré ou invalide.' })
    const result = await consumeTicket(ticket, flow.binding)
    if (!result) return ctx.response.badRequest({ message: 'Lien de connexion expiré ou invalide.' })
    return startSession(ctx, result.user, result.providerType)
  }
}
