import { createPublicKey, verify } from 'node:crypto'
import { DateTime } from 'luxon'
import { ManifestError } from '#services/update_version'

/**
 * Authentification du manifeste de mises à jour. Sans elle, quiconque contrôle l'adresse du manifeste (ou s'interpose sur le
 * trajet) pourrait afficher de faux numéros de version, de fausses « notes » et de faux liens à l'administrateur.
 *
 * Fichier publié (enveloppe) :
 *   { "format": "nexthop-manifest/1", "kid": "<clé>", "payload": "<base64url du JSON>", "signature": "<base64url Ed25519>" }
 * La signature porte sur  CONTEXT || octets exacts du payload  : on vérifie ce qui a été reçu, jamais une re-sérialisation.
 * L'algorithme est fixé (Ed25519) et absent du fichier : pas de choix d'algorithme par l'attaquant. Le préfixe de contexte
 * empêche de réutiliser une signature produite pour un autre usage. Le même format est produit par tools/release/.
 *
 * Contre le rejeu d'un ancien manifeste (qui masquerait un correctif de sécurité), le payload signé porte `issued_at` et
 * `expires_at` : un manifeste expiré est refusé, la durée de validité est plafonnée, et l'appelant refuse tout manifeste
 * plus ancien que le dernier reçu (voir update_service.ts).
 */
export const FORMAT = 'nexthop-manifest/1'
const CONTEXT = Buffer.from('nexthop-manifest/1\n', 'utf8')
export const MAX_VALID_DAYS = 180
/** Tolérance d'horloge : un manifeste émis « dans le futur » au-delà de cette marge est refusé (il bloquerait les suivants). */
const CLOCK_SKEW_HOURS = 24
const MAX_PAYLOAD_BYTES = 200 * 1024

export interface TrustedKey {
  kid: string
  pem: string
}

export const NO_KEYS_MESSAGE = "Aucune clé de signature n'est configurée : les mises à jour ne peuvent pas être authentifiées."

export class SignatureError extends ManifestError {}

export interface VerifiedManifest {
  /** Contenu signé (à valider ensuite avec parseManifest). */
  payload: unknown
  kid: string
  issuedAt: DateTime
  expiresAt: DateTime
}

const B64URL = /^[A-Za-z0-9_-]+$/
const fail = (message: string): never => {
  throw new SignatureError(message)
}

function isoDate(v: unknown, field: string): DateTime {
  const d = typeof v === 'string' ? DateTime.fromISO(v, { zone: 'utc' }) : null
  if (!d?.isValid) return fail(`Manifeste invalide : « ${field} » est absent ou n'est pas une date valide.`)
  return d
}

/**
 * Vérifie l'enveloppe `text` avec les clés de confiance, puis la fraîcheur du contenu signé. Lève SignatureError
 * (sous-classe de ManifestError, message lisible) au moindre défaut : aucun contenu non authentifié n'est renvoyé.
 */
export function verifySignedManifest(text: string, keys: TrustedKey[], now: DateTime): VerifiedManifest {
  if (!keys.length) return fail(NO_KEYS_MESSAGE)

  let envelope: unknown
  try {
    envelope = JSON.parse(text)
  } catch {
    return fail("Manifeste invalide : le fichier n'est pas du JSON valide.")
  }
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) return fail('Manifeste invalide : un objet JSON est attendu.')
  const e = envelope as Record<string, unknown>

  if (e.format !== FORMAT) return fail('Manifeste non signé ou de format non pris en charge : il est refusé.')
  if (typeof e.kid !== 'string' || typeof e.payload !== 'string' || typeof e.signature !== 'string') return fail('Manifeste invalide : enveloppe incomplète.')
  if (!B64URL.test(e.payload) || !B64URL.test(e.signature)) return fail('Manifeste invalide : encodage incorrect.')

  const key = keys.find((k) => k.kid === e.kid)
  if (!key) return fail("Manifeste signé avec une clé inconnue de cette installation : il est refusé.")

  const payload = Buffer.from(e.payload, 'base64url')
  const signature = Buffer.from(e.signature, 'base64url')
  if (payload.length === 0 || payload.length > MAX_PAYLOAD_BYTES || signature.length !== 64) return fail('Manifeste invalide : taille incorrecte.')

  let ok = false
  try {
    ok = verify(null, Buffer.concat([CONTEXT, payload]), createPublicKey(key.pem), signature)
  } catch {
    ok = false
  }
  if (!ok) return fail("Signature du manifeste invalide : ce fichier n'a pas été émis par l'éditeur ou a été modifié. Il est refusé.")

  // Contenu authentifié : on peut maintenant l'interpréter.
  let content: unknown
  try {
    content = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload))
  } catch {
    return fail('Manifeste invalide : contenu signé illisible.')
  }
  if (!content || typeof content !== 'object' || Array.isArray(content)) return fail('Manifeste invalide : un objet JSON est attendu.')
  const c = content as Record<string, unknown>

  const issuedAt = isoDate(c.issued_at, 'issued_at')
  const expiresAt = isoDate(c.expires_at, 'expires_at')
  if (expiresAt <= issuedAt || expiresAt.diff(issuedAt, 'days').days > MAX_VALID_DAYS) {
    return fail(`Manifeste invalide : la durée de validité doit être comprise entre 0 et ${MAX_VALID_DAYS} jours.`)
  }
  if (issuedAt > now.plus({ hours: CLOCK_SKEW_HOURS })) return fail("Manifeste invalide : sa date d'émission est dans le futur. Vérifiez l'horloge du serveur.")
  if (expiresAt <= now) return fail('Manifeste expiré : il doit être re-signé par l\'éditeur (ou l\'horloge du serveur est en avance).')

  return { payload: content, kid: key.kid, issuedAt, expiresAt }
}
