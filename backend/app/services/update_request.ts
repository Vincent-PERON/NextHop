import { randomUUID } from 'node:crypto'
import { DateTime } from 'luxon'
import { verifySignedManifest, type TrustedKey } from '#services/manifest_signature'
import { assess, parseManifest, parseSemver, ManifestError, type UpdateType } from '#services/update_version'

/**
 * Demande de mise à jour automatique : le fichier que l'application dépose pour l'AGENT installé sur le serveur (voir updater/).
 *
 * L'application n'a aucun accès à Docker et ne décide de rien : elle ne fait que demander. L'agent, lui, ne croit pas la demande
 * sur parole — il la revérifie seul (checkApplyRequest, exécuté dans l'image en cours, hors réseau) :
 *   - la demande embarque le manifeste SIGNÉ tel que reçu : l'agent en vérifie la signature avec les clés de l'éditeur ;
 *   - la version demandée doit être exactement celle que ce manifeste propose depuis la version RÉELLEMENT installée
 *     (celle de l'image, pas une valeur fournie par la demande) : pas de rétrogradation, pas de version inventée ;
 *   - la demande est fraîche (MAX_AGE) : un fichier oublié ne s'exécute pas des heures plus tard.
 * Une application compromise ne peut donc, au pire, que provoquer la mise à jour vers une version authentique et déjà proposée.
 */
export const REQUEST_PROTOCOL = 1
export const MAX_REQUEST_BYTES = 512 * 1024
export const MAX_AGE_MINUTES = 30

export interface ApplyRequest {
  protocol: number
  id: string
  target: string
  requested_at: string
  /** Enveloppe signée du manifeste, telle que reçue de l'éditeur. */
  manifest: string
}

export class RequestError extends Error {}
function fail(m: string): never {
  throw new RequestError(m)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function buildApplyRequest(input: { target: string; manifest: string; now: DateTime }): ApplyRequest {
  return { protocol: REQUEST_PROTOCOL, id: randomUUID(), target: input.target, requested_at: input.now.toUTC().toISO()!, manifest: input.manifest }
}

export interface CheckedRequest {
  id: string
  from: string
  target: string
  type: UpdateType
  security: boolean
  requiresMigration: boolean
}

/** Valide une demande. Lève RequestError (message sûr à afficher) au moindre défaut ; rien n'est exécuté ici. */
export function checkApplyRequest(raw: string, ctx: { currentVersion: string | null; keys: TrustedKey[]; now: DateTime }): CheckedRequest {
  if (Buffer.byteLength(raw) > MAX_REQUEST_BYTES) fail('Demande trop volumineuse.')
  let r: Record<string, unknown>
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error()
    r = parsed
  } catch {
    return fail('Demande illisible.')
  }
  if (r.protocol !== REQUEST_PROTOCOL) fail('Version de protocole non prise en charge.')
  if (typeof r.id !== 'string' || !UUID.test(r.id)) fail('Identifiant de demande invalide.')
  if (typeof r.target !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(r.target)) fail('Version demandée invalide.')
  if (typeof r.manifest !== 'string') fail('Manifeste absent.')

  const requestedAt = typeof r.requested_at === 'string' ? DateTime.fromISO(r.requested_at, { zone: 'utc' }) : null
  if (!requestedAt?.isValid) fail('Date de demande invalide.')
  const ageMin = ctx.now.diff(requestedAt as DateTime, 'minutes').minutes
  if (ageMin > MAX_AGE_MINUTES) fail('Demande trop ancienne : relancez la mise à jour.')
  if (ageMin < -5) fail("Date de demande dans le futur : vérifiez l'horloge du serveur.")

  const from = ctx.currentVersion
  if (!parseSemver(from)) fail("La version installée n'est pas connue : mise à jour automatique impossible.")

  let assessment
  try {
    const verified = verifySignedManifest(r.manifest, ctx.keys, ctx.now)
    assessment = assess(from, parseManifest(verified.payload))
  } catch (e) {
    if (e instanceof ManifestError) return fail(`Manifeste refusé : ${e.message}`)
    throw e
  }
  if (assessment?.state !== 'available' || assessment.target !== r.target) fail("Cette version n'est pas proposée depuis la version installée.")

  return {
    id: r.id as string,
    from: from as string,
    target: r.target as string,
    type: assessment.type as UpdateType,
    security: assessment.security,
    requiresMigration: assessment.requiresMigration,
  }
}
