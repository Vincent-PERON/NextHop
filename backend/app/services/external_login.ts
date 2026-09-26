import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Group from '#models/group'
import UserIdentity from '#models/user_identity'
import type AuthProvider from '#models/auth_provider'
import { ExternalAuthError, type ExternalIdentity } from '#services/external_auth'

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
const TICKET_TTL_SECONDS = 60
const sqlNow = (plusSeconds = 0) => DateTime.utc().plus({ seconds: plusSeconds }).toFormat('yyyy-LL-dd HH:mm:ss')

/**
 * Trouve (ou crée) le compte IPAM correspondant à une identité vérifiée :
 *  1. identité déjà liée (fournisseur + identifiant stable) ;
 *  2. sinon compte local de même e-mail : il est alors lié (premier rapprochement uniquement) ;
 *  3. sinon création automatique si elle est activée (utilisateur classique : lecture seule, jamais super-utilisateur) ;
 *  4. sinon refus.
 */
export async function resolveExternalUser(provider: AuthProvider, identity: ExternalIdentity): Promise<User> {
  const linked = await UserIdentity.query().where('provider_type', provider.type).where('subject', identity.subject).first()
  let user: User | null = linked ? await User.find(linked.userId) : null

  if (!user) {
    user = await User.query().whereRaw('LOWER(email) = ?', [identity.email.toLowerCase()]).first()
    if (!user) {
      if (!provider.autoCreate) throw new ExternalAuthError('not_provisioned')
      user = await db.transaction(async (trx) => {
        const created = await User.create(
          {
            email: identity.email.toLowerCase(),
            firstName: identity.firstName,
            lastName: identity.lastName,
            // mot de passe local inutilisable : le compte ne se connecte que par le fournisseur externe
            password: randomBytes(48).toString('base64url'),
            isActive: true,
            isSuperuser: false,
            mustChangeCredentials: false,
          },
          { client: trx }
        )
        if (provider.defaultGroupId && (await Group.find(provider.defaultGroupId, { client: trx }))) {
          await created.related('groups').attach([provider.defaultGroupId])
        }
        return created
      })
    }
    // liaison (idempotente si une requête concurrente l'a déjà faite)
    await UserIdentity.firstOrCreate({ providerType: provider.type, subject: identity.subject }, { userId: user.id })
  }

  if (!user.isActive) throw new ExternalAuthError('inactive')
  return user
}

/** Billet à usage unique (60 s), lié au navigateur par un secret (`binding`) gardé dans un cookie. */
export async function createTicket(userId: number, providerType: string, binding: string): Promise<string> {
  await db.from('sso_tickets').where('expires_at', '<', sqlNow()).delete()
  const token = randomBytes(32).toString('base64url')
  await db.table('sso_tickets').insert({
    token_hash: sha256(token),
    binding_hash: sha256(binding),
    user_id: userId,
    provider_type: providerType,
    expires_at: sqlNow(TICKET_TTL_SECONDS),
  })
  return token
}

/** Consomme le billet (suppression atomique) ; renvoie l'utilisateur ou null. */
export async function consumeTicket(token: string, binding: string): Promise<{ user: User; providerType: string } | null> {
  const row = await db.transaction(async (trx) => {
    const r = await trx.from('sso_tickets').where('token_hash', sha256(token)).forUpdate().first()
    if (r) await trx.from('sso_tickets').where('id', r.id).delete() // usage unique, même si les contrôles suivants échouent
    return r
  })
  if (!row) return null
  const expiresAt = row.expires_at instanceof Date ? DateTime.fromJSDate(row.expires_at, { zone: 'utc' }) : DateTime.fromSQL(String(row.expires_at), { zone: 'utc' })
  if (!expiresAt.isValid || expiresAt < DateTime.utc()) return null
  const a = Buffer.from(String(row.binding_hash))
  const b = Buffer.from(sha256(binding))
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  const user = await User.find(row.user_id)
  return user && user.isActive ? { user, providerType: row.provider_type } : null
}
