import { readFileSync } from 'node:fs'
import app from '@adonisjs/core/services/app'

// Base locale (registre IEEE MA-L, blocs 24 bits) : la recherche de fabricant reste possible même sans
// accès Internet depuis le serveur, et aucune adresse MAC interne n'est jamais envoyée à un service tiers.
let ouiDb: Record<string, string> | null = null
function db(): Record<string, string> {
  if (!ouiDb) ouiDb = JSON.parse(readFileSync(app.makePath('resources/oui.json'), 'utf8'))
  return ouiDb!
}

export interface MacVendorResult {
  mac: string
  oui: string
  vendor: string | null
  /** Bit U/L positionné : adresse générée localement (aléatoire/privée), jamais un fabricant enregistré. */
  locallyAdministered: boolean
  multicast: boolean
}

/** Ne garde que les caractères hexadécimaux ; accepte les séparateurs ':' '-' '.' ou leur absence. */
export function normalizeMac(input: string): string | null {
  const hex = input.replace(/[^0-9a-fA-F]/g, '').toUpperCase()
  if (hex.length < 6 || hex.length > 12) return null
  return hex
}

export function lookupMacVendor(input: string): MacVendorResult | null {
  const hex = normalizeMac(input)
  if (!hex) return null
  const oui = hex.slice(0, 6)
  const firstByte = parseInt(oui.slice(0, 2), 16)
  const locallyAdministered = (firstByte & 0b10) !== 0
  const multicast = (firstByte & 0b01) !== 0
  const vendor = locallyAdministered ? null : (db()[oui] ?? null)
  return { mac: hex, oui, vendor, locallyAdministered, multicast }
}
