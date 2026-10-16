import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import License from '#models/license'
import { getInstanceId } from '#services/instance'
import type * as Core from './license_core.js'

export type { LicenseFeature, LicensePayload } from './license_core.js'
type LicensePayload = Core.LicensePayload
type LicenseFeature = Core.LicenseFeature

/**
 * Fine couche d'accès à la base autour du cœur de licence (./license_core.ts), qui contient toute la
 * logique de vérification : clés, signature, liaison à l'installation, validité.
 *
 * Dans l'image livrée (`npm run build:protected`), le cœur n'existe qu'en bytecode V8
 * (`license_core.jsc`, voir scripts/protect-build.mjs). En développement et en test, il est chargé
 * depuis sa source. En production, l'absence du bytecode est une erreur : on ne retombe jamais
 * silencieusement sur une autre version du code.
 */
async function loadCore(): Promise<typeof Core> {
  const jsc = fileURLToPath(new URL('./license_core.jsc', import.meta.url))
  if (existsSync(jsc)) {
    const require = createRequire(import.meta.url)
    require('bytenode')
    return require(jsc)
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Module de licence protégé introuvable (license_core.jsc) : construire avec `npm run build:protected`.')
  }
  return import('./license_core.js')
}

const core = await loadCore()

export const LICENSE_FEATURES = core.LICENSE_FEATURES

type VerifyResult = Core.VerifyResult

/** Décode, vérifie la signature, puis contrôle que la licence correspond à CETTE installation. */
export async function verifyRaw(raw: string): Promise<VerifyResult> {
  return core.verifyRaw(raw, await getInstanceId())
}

export function isExpired(payload: LicensePayload): boolean {
  return core.isExpired(payload)
}

export interface LicenseStatus {
  /** Identifiant de CETTE installation : à communiquer à l'éditeur pour obtenir une licence liée. */
  instanceId: string
  present: boolean
  valid: boolean
  expired: boolean
  reason?: string
  payload?: LicensePayload
}

/** Toujours relu/revérifié depuis la base (pas de cache) : coût négligeable, évite tout état périmé. */
export async function getLicenseStatus(): Promise<LicenseStatus> {
  const instanceId = await getInstanceId()
  const row = await License.find(1)
  if (!row) return { instanceId, present: false, valid: false, expired: false }
  const result = core.verifyRaw(row.raw, instanceId)
  if (!result.valid) return { instanceId, present: true, valid: false, expired: false, reason: result.reason }
  const expired = core.isExpired(result.payload)
  return { instanceId, present: true, valid: !expired, expired, payload: result.payload }
}

export async function hasFeature(feature: LicenseFeature): Promise<boolean> {
  const status = await getLicenseStatus()
  return status.valid && !!status.payload?.features.includes(feature)
}
