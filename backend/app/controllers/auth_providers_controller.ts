import type { HttpContext } from '@adonisjs/core/http'
import encryption from '@adonisjs/core/services/encryption'
import AuthProvider, { PROVIDER_TYPES, type ProviderConfig, type ProviderType, type LdapConfig } from '#models/auth_provider'
import Group from '#models/group'
import { googleProviderValidator, ldapProviderValidator, microsoftProviderValidator, providerTestValidator } from '#validators/auth_provider'
import { audit, diffOf } from '#services/audit'
import { unprocessable } from '#exceptions/unprocessable'
import { ldapTest } from '#services/ldap_service'
import { oidcDiscoveryTest, redirectUri, type OidcType } from '#services/oidc_service'
import { hasFeature } from '#services/license'

const DEFAULTS: Record<ProviderType, { label: string; config: ProviderConfig }> = {
  ldap: {
    label: 'LDAP',
    config: { url: '', start_tls: true, bind_dn: '', base_dn: '', login_attribute: 'uid', extra_filter: null, email_attribute: 'mail', first_name_attribute: 'givenName', last_name_attribute: 'sn', ca_certificate: null },
  },
  microsoft: { label: 'Microsoft', config: { tenant_id: '', client_id: '', public_url: '' } },
  google: { label: 'Google Workspace', config: { client_id: '', hosted_domain: '', public_url: '' } },
}

const isType = (t: string): t is ProviderType => (PROVIDER_TYPES as readonly string[]).includes(t)

/** Origine publique de l'application : https obligatoire, http toléré uniquement en local. */
function normalizePublicUrl(raw: string): string {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return unprocessable("URL publique invalide (exemple : https://ipam.exemple.fr).")
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) return unprocessable("L'URL publique doit être en https (http n'est toléré que pour localhost / 127.0.0.1).")
  if (u.username || u.password) return unprocessable("L'URL publique ne doit pas contenir d'identifiants.")
  return u.origin
}

function present(type: ProviderType, p: AuthProvider | null, licensed: boolean) {
  const d = DEFAULTS[type]
  const config = (p?.config ?? d.config) as ProviderConfig
  const oidcUrl = type !== 'ldap' && (config as { public_url: string }).public_url
  return {
    type,
    licensed,
    configured: !!p,
    enabled: p?.enabled ?? false,
    label: p?.label ?? d.label,
    auto_create: p?.autoCreate ?? false,
    default_group_id: p?.defaultGroupId ?? null,
    config,
    has_secret: !!p?.secretEnc,
    // adresse à déclarer chez le fournisseur (« URI de redirection »)
    redirect_uri: oidcUrl ? redirectUri(type as OidcType, config as { public_url: string }) : null,
  }
}

/** Configuration des fournisseurs de connexion externes : super-utilisateurs uniquement (middleware de route). */
export default class AuthProvidersController {
  async index() {
    const rows = await AuthProvider.all()
    const licensed = await hasFeature('ldap_sso')
    return PROVIDER_TYPES.map((t) => present(t, rows.find((r) => r.type === t) ?? null, licensed))
  }

  async update(ctx: HttpContext) {
    const type = ctx.params.type as string
    if (!isType(type)) return ctx.response.notFound({ message: 'Fournisseur inconnu.' })
    if (!(await hasFeature('ldap_sso'))) return unprocessable('Licence requise pour configurer la connexion LDAP/SSO.')
    const validator: any = type === 'ldap' ? ldapProviderValidator : type === 'microsoft' ? microsoftProviderValidator : googleProviderValidator
    const payload: any = await ctx.request.validateUsing(validator)
    const config = { ...payload.config }

    if (type === 'ldap') {
      const c = config as LdapConfig
      // sans chiffrement, le mot de passe des utilisateurs et du compte de service circuleraient en clair
      if (c.url.toLowerCase().startsWith('ldap://') && !c.start_tls) return unprocessable('Une connexion ldap:// exige STARTTLS (ou utilisez ldaps://) : les mots de passe ne doivent pas circuler en clair.')
      if (c.extra_filter) {
        const f = c.extra_filter
        if (!f.startsWith('(') || !f.endsWith(')') || [...f].filter((x) => x === '(').length !== [...f].filter((x) => x === ')').length) return unprocessable('Filtre complémentaire invalide : il doit être entre parenthèses, ex. (memberOf=CN=ipam,OU=Groupes,DC=exemple,DC=fr).')
      } else c.extra_filter = null
      if (c.ca_certificate) {
        if (!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(c.ca_certificate.trim())) return unprocessable('Certificat de l’autorité invalide : format PEM attendu (-----BEGIN CERTIFICATE-----).')
      } else c.ca_certificate = null
    } else {
      config.public_url = normalizePublicUrl(config.public_url)
      if (type === 'microsoft') config.tenant_id = config.tenant_id.toLowerCase()
      if (type === 'google') config.hosted_domain = config.hosted_domain.toLowerCase()
    }
    if (payload.default_group_id && !(await Group.find(payload.default_group_id))) return unprocessable('Groupe par défaut introuvable.')

    const existing = await AuthProvider.query().where('type', type).first()
    // le secret est en écriture seule : absent = conservé, null = effacé
    let secretEnc = existing?.secretEnc ?? null
    if (payload.secret === null) secretEnc = null
    else if (typeof payload.secret === 'string') secretEnc = encryption.encrypt(payload.secret)
    if (payload.enabled && !secretEnc) return unprocessable(type === 'ldap' ? 'Le mot de passe du compte de service est requis pour activer ce fournisseur.' : 'Le secret client est requis pour activer ce fournisseur.')

    const before = existing ? { ...present(type, existing, true), has_secret: undefined } : null
    const values = { type, enabled: payload.enabled, label: payload.label, config, secretEnc, autoCreate: payload.auto_create, defaultGroupId: payload.default_group_id ?? null }
    const row = existing ? existing.merge(values) : new AuthProvider().fill(values)
    await row.save()

    const after = { ...present(type, row, true), has_secret: undefined }
    const diff = before ? diffOf(before as Record<string, unknown>, after as Record<string, unknown>) : {}
    if (payload.secret !== undefined) diff.secret_changed = [false, true]
    await audit(ctx, existing ? 'update' : 'create', 'auth_provider', row.id, existing ? { label: type, diff } : { label: type, values: { enabled: row.enabled, label: row.label, auto_create: row.autoCreate } })
    return present(type, row, true)
  }

  /** Vérifie l'enregistrement courant (à enregistrer d'abord) ; ne crée aucun compte. */
  async test(ctx: HttpContext) {
    const type = ctx.params.type as string
    if (!isType(type)) return ctx.response.notFound({ message: 'Fournisseur inconnu.' })
    if (!(await hasFeature('ldap_sso'))) return unprocessable('Licence requise pour configurer la connexion LDAP/SSO.')
    const { username } = await ctx.request.validateUsing(providerTestValidator)
    const row = await AuthProvider.query().where('type', type).first()
    if (!row) return unprocessable("Enregistrez d'abord la configuration avant de la tester.")
    if (!row.secretEnc) return unprocessable(type === 'ldap' ? 'Mot de passe du compte de service manquant.' : 'Secret client manquant.')
    const secret = encryption.decrypt<string>(row.secretEnc)
    if (secret === null) return unprocessable('Le secret enregistré est illisible (clé APP_KEY modifiée ?) : saisissez-le à nouveau.')

    if (type === 'ldap') {
      const checks = await ldapTest(row.config as LdapConfig, secret, username)
      return { ok: checks.every((c) => c.ok), checks }
    }
    try {
      const issuer = await oidcDiscoveryTest({ type: type as OidcType, config: row.config as any, secret })
      return {
        ok: true,
        checks: [
          { label: 'Découverte OpenID Connect', ok: true, detail: issuer },
          { label: 'Secret client', ok: true, detail: 'vérifié par le fournisseur à la première connexion' },
        ],
      }
    } catch {
      return { ok: false, checks: [{ label: 'Découverte OpenID Connect', ok: false, detail: "Le fournisseur n'a pas répondu (vérifiez l'identifiant du locataire / le domaine et l'accès Internet du serveur)." }] }
    }
  }
}
