import * as oidc from 'openid-client'
import env from '#start/env'
import type { GoogleConfig, MicrosoftConfig } from '#models/auth_provider'
import { EMAIL_RE, ExternalAuthError, type ExternalIdentity } from '#services/external_auth'

export type OidcType = 'microsoft' | 'google'
export interface OidcProvider {
  type: OidcType
  config: MicrosoftConfig | GoogleConfig
  secret: string
}

const FETCH_TIMEOUT_MS = 10_000

export const callbackPath = (type: OidcType) => `/api/auth/sso/${type}/callback`
export const redirectUri = (type: OidcType, config: { public_url: string }) => `${config.public_url}${callbackPath(type)}`

/** Émetteur fixe, construit à partir de la configuration : jamais d'URL de découverte saisie librement. */
export function issuerFor(type: OidcType, config: MicrosoftConfig | GoogleConfig): URL {
  if (type === 'microsoft') return new URL(`https://login.microsoftonline.com/${(config as MicrosoftConfig).tenant_id}/v2.0`)
  return new URL('https://accounts.google.com')
}

// Uniquement pour les tests : point d'entrée vers un faux fournisseur d'identité local (http autorisé alors).
let testIssuer: URL | null = null
export const setTestIssuer = (u: URL | null) => {
  if (env.get('NODE_ENV') !== 'test') throw new Error('Réservé aux tests')
  testIssuer = u
}

async function getConfiguration(p: OidcProvider): Promise<oidc.Configuration> {
  const issuer = testIssuer ?? issuerFor(p.type, p.config)
  return oidc.discovery(issuer, p.config.client_id, p.secret, undefined, {
    // délai borné sur toutes les requêtes vers le fournisseur
    [oidc.customFetch]: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }),
    execute: testIssuer ? [oidc.allowInsecureRequests] : [],
  })
}

export interface FlowState {
  state: string
  nonce: string
  verifier: string
}

/** Démarre l'autorisation : code + PKCE (S256), state et nonce aléatoires. */
export async function oidcStart(p: OidcProvider): Promise<{ url: URL; flow: FlowState }> {
  const configuration = await getConfiguration(p).catch((e) => {
    throw new ExternalAuthError('unavailable', `découverte impossible : ${e instanceof Error ? e.message : e}`)
  })
  const flow: FlowState = { state: oidc.randomState(), nonce: oidc.randomNonce(), verifier: oidc.randomPKCECodeVerifier() }
  const params: Record<string, string> = {
    redirect_uri: redirectUri(p.type, p.config),
    scope: 'openid profile email',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }
  if (p.type === 'google') params.hd = (p.config as GoogleConfig).hosted_domain // simple indication ; la vérification se fait sur le jeton
  return { url: oidc.buildAuthorizationUrl(configuration, params), flow }
}

/** Test de configuration : la découverte doit aboutir (le secret client n'est vérifié qu'à la première connexion). */
export async function oidcDiscoveryTest(p: OidcProvider): Promise<string> {
  const configuration = await getConfiguration(p)
  return configuration.serverMetadata().issuer
}

/** Termine l'autorisation : échange du code (PKCE), validation du jeton d'identité, puis contrôles propres au fournisseur. */
export async function oidcComplete(p: OidcProvider, callbackQuery: string, flow: FlowState): Promise<ExternalIdentity> {
  const configuration = await getConfiguration(p).catch((e) => {
    throw new ExternalAuthError('unavailable', `découverte impossible : ${e instanceof Error ? e.message : e}`)
  })
  const current = new URL(redirectUri(p.type, p.config))
  current.search = callbackQuery // l'URL de base vient de la configuration, jamais des en-têtes de la requête
  let claims: oidc.IDToken
  try {
    const tokens = await oidc.authorizationCodeGrant(configuration, current, {
      pkceCodeVerifier: flow.verifier,
      expectedState: flow.state,
      expectedNonce: flow.nonce,
      idTokenExpected: true,
    })
    const c = tokens.claims()
    if (!c) throw new Error('jeton d’identité absent')
    claims = c
  } catch (e) {
    throw new ExternalAuthError('failed', e instanceof Error ? `${e.name}: ${e.message}` : String(e))
  }
  return mapClaims(p, claims)
}

/** Contrôles d'identité propres à chaque fournisseur (exportée pour les tests). */
export function mapClaims(p: Pick<OidcProvider, 'type' | 'config'>, claims: Record<string, unknown>): ExternalIdentity {
  const str = (k: string) => (typeof claims[k] === 'string' && (claims[k] as string).trim() ? (claims[k] as string).trim() : null)

  if (p.type === 'google') {
    const cfg = p.config as GoogleConfig
    // Google Workspace : le domaine hébergé doit être celui configuré, et l'e-mail vérifié
    if (str('hd')?.toLowerCase() !== cfg.hosted_domain.toLowerCase()) throw new ExternalAuthError('denied', 'domaine Google Workspace non autorisé')
    const email = str('email')?.toLowerCase()
    if (claims.email_verified !== true || !email || !EMAIL_RE.test(email)) throw new ExternalAuthError('no_email')
    const sub = str('sub')
    if (!sub) throw new ExternalAuthError('failed', 'sub absent')
    return { subject: sub, email, firstName: str('given_name'), lastName: str('family_name') }
  }

  const cfg = p.config as MicrosoftConfig
  // Microsoft : le locataire (tid) doit être celui configuré ; l'identifiant stable est l'oid
  if (str('tid')?.toLowerCase() !== cfg.tenant_id.toLowerCase()) throw new ExternalAuthError('denied', 'locataire Microsoft non autorisé')
  const email = (str('email') ?? str('preferred_username'))?.toLowerCase()
  if (!email || !EMAIL_RE.test(email)) throw new ExternalAuthError('no_email')
  const subject = str('oid') ?? str('sub')
  if (!subject) throw new ExternalAuthError('failed', 'oid absent')
  return { subject: `${cfg.tenant_id.toLowerCase()}:${subject}`, email, firstName: str('given_name') ?? str('name'), lastName: str('family_name') }
}
