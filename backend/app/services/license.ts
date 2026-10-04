import { createPublicKey, createDecipheriv, verify } from 'node:crypto'
import License from '#models/license'

/**
 * Système de licence. L'outil de génération (clé privée incluse) vit volontairement HORS de ce
 * dépôt — voir ../nexthop-license-tool/ sur la machine de l'éditeur, jamais ici, jamais déployé
 * avec l'application.
 *
 * Protection réelle contre la falsification : la signature Ed25519 ci-dessous, vérifiée avec
 * cette clé PUBLIQUE (sans risque à committer). La clé privée correspondante ne doit jamais
 * exister dans ce dépôt ni dans l'image déployée — sans elle, personne ne peut forger ou
 * prolonger une licence, même avec accès complet à ce code source.
 *
 * AES_KEY_HEX n'apporte que de la CONFIDENTIALITÉ (empêcher la lecture en clair du contenu
 * d'un fichier .lic) : comme elle est embarquée dans l'application, elle est en théorie
 * extractible par quelqu'un ayant accès au binaire/image déployée — ce n'est PAS un mécanisme
 * de sécurité contre la contrefaçon. Doit rester identique à la constante de même nom dans
 * generate-license.mjs (outil externe).
 */
const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAifqZIA8I4gKo9aakQFOimbHO3lqa36N1XMgxpEdm/44=
-----END PUBLIC KEY-----`
const AES_KEY_HEX = '607b96e0fd60ea7338c52a9c26577bb2622da969f569a43fb33cb95aa20d5055'

const PUBLIC_KEY = createPublicKey(PUBLIC_KEY_PEM)
const AES_KEY = Buffer.from(AES_KEY_HEX, 'hex')

// `phpipam_import` est distinct de `modules` : permet de vendre l'import phpIPAM à l'acte (usage
// unique, migration) sans débloquer les autres modules (PABX, Fibre). `modules` reste suffisant
// pour couvrir aussi l'import — voir #services/modules (phpipamImportLicensed).
// `rack_inspection` (ronde des baies) est lui aussi indépendant de `modules` : métier différent
// (inspection physique), jamais débloqué automatiquement par une licence « modules ».
export const LICENSE_FEATURES = ['modules', 'ldap_sso', 'phpipam_import', 'rack_inspection'] as const
export type LicenseFeature = (typeof LICENSE_FEATURES)[number]

export interface LicensePayload {
  id: string
  customerName: string
  features: LicenseFeature[]
  issuedAt: string
  expiresAt: string
}

type VerifyResult = { valid: true; payload: LicensePayload } | { valid: false; reason: string }

function isLicenseFeature(v: unknown): v is LicenseFeature {
  return typeof v === 'string' && (LICENSE_FEATURES as readonly string[]).includes(v)
}

/** Décode, vérifie la signature puis déchiffre un blob `.lic` brut. N'exécute jamais rien : ne fait que lire des données. */
export function verifyRaw(raw: string): VerifyResult {
  let envelope: { v?: number; iv?: string; ciphertext?: string; authTag?: string; sig?: string }
  try {
    envelope = JSON.parse(Buffer.from(raw.trim(), 'base64url').toString('utf8'))
  } catch {
    return { valid: false, reason: 'Fichier de licence illisible.' }
  }
  if (envelope.v !== 1 || !envelope.iv || !envelope.ciphertext || !envelope.authTag || !envelope.sig) {
    return { valid: false, reason: 'Format de licence non reconnu.' }
  }

  let iv: Buffer, ciphertext: Buffer, authTag: Buffer, sig: Buffer
  try {
    iv = Buffer.from(envelope.iv, 'base64')
    ciphertext = Buffer.from(envelope.ciphertext, 'base64')
    authTag = Buffer.from(envelope.authTag, 'base64')
    sig = Buffer.from(envelope.sig, 'base64')
  } catch {
    return { valid: false, reason: 'Format de licence non reconnu.' }
  }

  // Signature vérifiée AVANT tout déchiffrement : une licence altérée n'est jamais traitée plus loin.
  const signed = Buffer.concat([iv, ciphertext, authTag])
  let signatureOk: boolean
  try {
    signatureOk = verify(null, signed, PUBLIC_KEY, sig)
  } catch {
    signatureOk = false
  }
  if (!signatureOk) return { valid: false, reason: 'Signature invalide : licence falsifiée ou corrompue.' }

  let plain: string
  try {
    const decipher = createDecipheriv('aes-256-gcm', AES_KEY, iv)
    decipher.setAuthTag(authTag)
    plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  } catch {
    return { valid: false, reason: 'Licence illisible (déchiffrement impossible).' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(plain)
  } catch {
    return { valid: false, reason: 'Contenu de licence illisible.' }
  }
  const p = parsed as Partial<LicensePayload>
  if (
    typeof p.id !== 'string' ||
    typeof p.customerName !== 'string' ||
    !p.customerName.trim() ||
    !Array.isArray(p.features) ||
    !p.features.every(isLicenseFeature) ||
    typeof p.issuedAt !== 'string' ||
    Number.isNaN(Date.parse(p.issuedAt)) ||
    typeof p.expiresAt !== 'string' ||
    Number.isNaN(Date.parse(p.expiresAt))
  ) {
    return { valid: false, reason: 'Contenu de licence invalide.' }
  }

  return { valid: true, payload: p as LicensePayload }
}

export function isExpired(payload: LicensePayload): boolean {
  return Date.now() > Date.parse(payload.expiresAt)
}

export interface LicenseStatus {
  present: boolean
  valid: boolean
  expired: boolean
  reason?: string
  payload?: LicensePayload
}

/** Toujours relu/revérifié depuis la base (pas de cache) : coût négligeable, évite tout état périmé. */
export async function getLicenseStatus(): Promise<LicenseStatus> {
  const row = await License.find(1)
  if (!row) return { present: false, valid: false, expired: false }
  const result = verifyRaw(row.raw)
  if (!result.valid) return { present: true, valid: false, expired: false, reason: result.reason }
  const expired = isExpired(result.payload)
  return { present: true, valid: !expired, expired, payload: result.payload }
}

export async function hasFeature(feature: LicenseFeature): Promise<boolean> {
  const status = await getLicenseStatus()
  return status.valid && !!status.payload?.features.includes(feature)
}
