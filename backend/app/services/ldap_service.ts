import type { ConnectionOptions } from 'node:tls'
import { Client, InvalidCredentialsError, SizeLimitExceededError } from 'ldapts'
import type { LdapConfig } from '#models/auth_provider'
import { EMAIL_RE, ExternalAuthError, type ExternalIdentity } from '#services/external_auth'

/** Sous-ensemble du client ldapts utilisé ici (permet de le simuler en test). */
export interface LdapClientLike {
  startTLS(options?: ConnectionOptions): Promise<void>
  bind(dn: string, password: string): Promise<void>
  search(base: string, options: Record<string, unknown>): Promise<{ searchEntries: Record<string, unknown>[] }>
  unbind(): Promise<void>
}

const TIMEOUT_MS = 10_000

const defaultFactory = (config: LdapConfig): LdapClientLike =>
  new Client({
    url: config.url,
    timeout: TIMEOUT_MS,
    connectTimeout: TIMEOUT_MS,
    // options TLS dès la connexion uniquement pour ldaps:// (avec ldap://, leur simple présence force une connexion TLS) ;
    // STARTTLS les reçoit au moment de la mise à niveau
    ...(config.url.toLowerCase().startsWith('ldaps://') ? { tlsOptions: tlsOptions(config) } : {}),
  }) as unknown as LdapClientLike

let factory: (config: LdapConfig) => LdapClientLike = defaultFactory

/** Uniquement pour les tests. */
export const setLdapClientFactory = (f: typeof factory | null) => {
  factory = f ?? defaultFactory
}

/** Le certificat du serveur est toujours vérifié (nom compris) ; une AC privée peut être fournie. */
function tlsOptions(config: LdapConfig): ConnectionOptions {
  return { rejectUnauthorized: true, minVersion: 'TLSv1.2', ...(config.ca_certificate ? { ca: [config.ca_certificate] } : {}) }
}

/** Échappement RFC 4515 d'une valeur de filtre (aucune injection possible depuis l'identifiant saisi). */
export const escapeFilterValue = (v: string) => v.replace(/[\\*()\0]/g, (c) => `\\${c.charCodeAt(0).toString(16).padStart(2, '0')}`)

export function buildUserFilter(config: Pick<LdapConfig, 'login_attribute' | 'extra_filter'>, username: string) {
  const base = `(${config.login_attribute}=${escapeFilterValue(username)})`
  return config.extra_filter ? `(&${base}${config.extra_filter})` : base
}

const first = (v: unknown): string | null => {
  const x = Array.isArray(v) ? v[0] : v
  if (typeof x === 'string') return x.trim() || null
  if (Buffer.isBuffer(x)) return x.toString('utf8').trim() || null
  return null
}

async function connect(config: LdapConfig): Promise<LdapClientLike> {
  const client = factory(config)
  if (config.start_tls) await client.startTLS(tlsOptions(config))
  return client
}

/** Traduit une erreur technique en code d'authentification (le détail reste dans les journaux serveur). */
function classify(e: unknown): ExternalAuthError {
  if (e instanceof ExternalAuthError) return e
  if (e instanceof InvalidCredentialsError) return new ExternalAuthError('invalid')
  return new ExternalAuthError('unavailable', e instanceof Error ? `${e.name}: ${e.message}` : String(e))
}

/**
 * Authentifie un utilisateur : recherche par compte de service, puis liaison (bind) avec le DN trouvé et le mot de passe saisi.
 * Refuse les mots de passe vides (un bind sans mot de passe est « anonyme » et réussit sur beaucoup d'annuaires).
 */
export async function ldapAuthenticate(config: LdapConfig, bindPassword: string, username: string, password: string): Promise<ExternalIdentity> {
  if (!username || username.length > 256 || username.includes('\0')) throw new ExternalAuthError('invalid')
  if (!password || password.length > 512 || password.includes('\0')) throw new ExternalAuthError('invalid')

  let entry: Record<string, unknown>
  const service = await connect(config).catch((e) => Promise.reject(classify(e)))
  try {
    await service.bind(config.bind_dn, bindPassword).catch((e) => {
      // un compte de service refusé est un problème de configuration, pas un mauvais mot de passe utilisateur
      throw e instanceof InvalidCredentialsError ? new ExternalAuthError('unavailable', 'compte de service refusé') : classify(e)
    })
    const attrs = [config.login_attribute, config.email_attribute, config.first_name_attribute, config.last_name_attribute]
    let entries: Record<string, unknown>[]
    try {
      entries = (await service.search(config.base_dn, { scope: 'sub', filter: buildUserFilter(config, username), attributes: attrs, sizeLimit: 2, timeLimit: 10 })).searchEntries
    } catch (e) {
      if (e instanceof SizeLimitExceededError) throw new ExternalAuthError('invalid', 'identifiant ambigu')
      throw classify(e)
    }
    if (entries.length !== 1) throw new ExternalAuthError('invalid', entries.length ? 'identifiant ambigu' : 'utilisateur introuvable')
    entry = entries[0]
  } finally {
    await service.unbind().catch(() => {})
  }

  const userClient = await connect(config).catch((e) => Promise.reject(classify(e)))
  try {
    await userClient.bind(String(entry.dn), password).catch((e) => {
      throw classify(e)
    })
  } finally {
    await userClient.unbind().catch(() => {})
  }

  const email = first(entry[config.email_attribute])?.toLowerCase() ?? null
  if (!email || !EMAIL_RE.test(email)) throw new ExternalAuthError('no_email')
  return {
    subject: (first(entry[config.login_attribute]) ?? username).toLowerCase(),
    email,
    firstName: first(entry[config.first_name_attribute]),
    lastName: first(entry[config.last_name_attribute]),
  }
}

export interface LdapCheck {
  label: string
  ok: boolean
  detail?: string
}

/** Message lisible pour l'administrateur (jamais de secret). */
function adminMessage(e: unknown): string {
  const err = classify(e)
  const raw = String((e as { code?: string })?.code ?? '') + ' ' + (e instanceof Error ? e.message : '')
  if (/ECONNREFUSED/.test(raw)) return 'Connexion refusée (serveur arrêté, mauvais port ou pare-feu).'
  if (/ENOTFOUND|EAI_AGAIN/.test(raw)) return 'Nom de serveur introuvable.'
  if (/ETIMEDOUT|timeout|timed out/i.test(raw)) return "Délai dépassé (serveur injoignable ou pare-feu)."
  if (/CERT|SELF.SIGNED|certificate|altname|UNABLE_TO_VERIFY/i.test(raw)) return "Certificat du serveur non reconnu : ajoutez l'autorité de certification, ou vérifiez le nom du serveur."
  if (err.code === 'unavailable' && /compte de service/.test(err.message)) return 'Compte de service refusé (DN ou mot de passe incorrect).'
  if (e instanceof InvalidCredentialsError) return 'Compte de service refusé (DN ou mot de passe incorrect).'
  return "L'annuaire a refusé la requête (vérifiez le DN de base et les droits du compte de service)."
}

/** Vérifie la configuration : connexion + TLS, compte de service, DN de base et, si fourni, recherche d'un utilisateur. */
export async function ldapTest(config: LdapConfig, bindPassword: string, username?: string): Promise<LdapCheck[]> {
  const checks: LdapCheck[] = []
  let client: LdapClientLike
  try {
    client = await connect(config)
  } catch (e) {
    const detail = /ECONN|ENOTFOUND|EAI_AGAIN|TIMEDOUT|timeout|CERT|SELF.SIGNED|certificate|altname|UNABLE_TO_VERIFY/i.test(`${(e as { code?: string })?.code} ${(e as Error)?.message}`)
      ? adminMessage(e)
      : 'STARTTLS refusé par le serveur (non activé sur ce serveur ?).'
    return [{ label: 'Connexion (STARTTLS)', ok: false, detail }]
  }
  try {
    try {
      // la connexion réseau s'établit réellement au premier échange : on teste donc connexion et compte de service ensemble
      await client.bind(config.bind_dn, bindPassword)
      checks.push({ label: config.start_tls ? 'Connexion STARTTLS et compte de service' : 'Connexion et compte de service', ok: true })
    } catch (e) {
      checks.push({ label: 'Connexion et compte de service', ok: false, detail: adminMessage(e) })
      return checks
    }
    try {
      await client.search(config.base_dn, { scope: 'base', filter: '(objectClass=*)', attributes: ['1.1'], sizeLimit: 1, timeLimit: 10 })
      checks.push({ label: 'DN de base', ok: true })
    } catch (e) {
      checks.push({ label: 'DN de base', ok: false, detail: adminMessage(e) })
      return checks
    }
    if (username) {
      try {
        const { searchEntries } = await client.search(config.base_dn, { scope: 'sub', filter: buildUserFilter(config, username), attributes: [config.email_attribute], sizeLimit: 2, timeLimit: 10 })
        if (searchEntries.length === 1) {
          const mail = first(searchEntries[0][config.email_attribute])
          checks.push({ label: `Utilisateur « ${username} »`, ok: !!mail, detail: mail ? `trouvé (e-mail : ${mail})` : `trouvé, mais l'attribut « ${config.email_attribute} » est vide : la connexion sera refusée` })
        } else checks.push({ label: `Utilisateur « ${username} »`, ok: false, detail: searchEntries.length ? 'plusieurs correspondances' : 'introuvable avec ce filtre' })
      } catch (e) {
        checks.push({ label: `Utilisateur « ${username} »`, ok: false, detail: adminMessage(e) })
      }
    }
  } finally {
    await client.unbind().catch(() => {})
  }
  return checks
}
