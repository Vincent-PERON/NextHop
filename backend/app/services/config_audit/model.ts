/**
 * Modèle NORMALISÉ d'une configuration d'équipement réseau, indépendant du constructeur. Chaque pilote (drivers/) traduit la
 * configuration propre à son système (FortiOS, IOS, ProCurve, Comware, EXOS, VOSS…) vers ce modèle ; la détection des
 * changements (diff.ts) ne compare que ce modèle. On ne conserve JAMAIS la configuration brute : seulement ce modèle, dont les
 * « blocs » (extraits de configuration) ont été expurgés des secrets (voir redact.ts).
 *
 * Trois familles seulement, volontairement (périmètre fixé par l'exploitant) :
 *   - interfaces VLAN de niveau 3 (SVI) : ajout ou changement d'adresse ;
 *   - ports trunk 802.1Q : changement des VLAN transportés ou du VLAN natif ;
 *   - règles de pare-feu : ajout.
 */
export interface L3Vlan {
  vlan: number
  /** Nom de l'interface sur l'équipement (ex. « Vlan120 », « vlan120 »). */
  interface: string
  /** Adresses IPv4 au format « 10.10.120.1/24 », triées. */
  addresses: string[]
  shutdown: boolean
  /** Extrait de configuration (expurgé des secrets). */
  block: string
}

export interface Trunk {
  port: string
  /** VLAN transportés étiquetés : liste canonique « 10,20,30-40 », ou « all ». */
  tagged: string
  native: number | null
  block: string
}

export interface FirewallRule {
  /** Identifiant propre à l'équipement (ex. numéro de politique FortiOS). */
  id: string
  name: string | null
  /** Résumé lisible (« lan → wan2 · accept »). */
  summary: string
  block: string
}

export interface ConfigModel {
  schema: 1
  l3Vlans: Record<string, L3Vlan>
  trunks: Record<string, Trunk>
  rules: Record<string, FirewallRule>
}

export const emptyModel = (): ConfigModel => ({ schema: 1, l3Vlans: {}, trunks: {}, rules: {} })

export const modelSize = (m: ConfigModel) => Object.keys(m.l3Vlans).length + Object.keys(m.trunks).length + Object.keys(m.rules).length

/** Relit un modèle enregistré (JSON) en validant sa forme ; null si absent ou invalide (le prochain passage refait la référence). */
export function readModel(raw: unknown): ConfigModel | null {
  if (!raw || typeof raw !== 'object') return null
  const m = raw as Partial<ConfigModel>
  if (m.schema !== 1 || typeof m.l3Vlans !== 'object' || typeof m.trunks !== 'object' || typeof m.rules !== 'object') return null
  if (!m.l3Vlans || !m.trunks || !m.rules) return null
  return m as ConfigModel
}

// ---- VLAN : listes « 10,20,30-40 », « 10 20 30 to 40 », « all » -----------------------------------------------------------

const MAX_VLAN = 4094
export const ALL_VLANS = 'all'

/** Analyse une liste de VLAN (séparateurs virgule ou espace, plages « a-b » ou « a to b », « all »). null = non reconnue. */
export function parseVlanList(spec: string): Set<number> | 'all' | null {
  const text = spec.trim().toLowerCase()
  if (!text) return null
  if (text === 'all') return 'all'
  const tokens = text.replace(/\s+to\s+/g, '-').split(/[\s,]+/).filter(Boolean)
  const out = new Set<number>()
  for (const t of tokens) {
    const m = /^(\d{1,4})(?:-(\d{1,4}))?$/.exec(t)
    if (!m) return null
    const a = Number(m[1])
    const b = m[2] === undefined ? a : Number(m[2])
    if (a < 1 || b > MAX_VLAN || a > b) return null
    for (let v = a; v <= b; v++) out.add(v)
  }
  return out
}

/** Forme canonique d'un ensemble de VLAN : « 1-4094 » → « all », sinon « 10,20,30-40 ». */
export function formatVlanSet(set: Set<number> | 'all'): string {
  if (set === 'all') return ALL_VLANS
  if (set.size >= MAX_VLAN) return ALL_VLANS
  const sorted = [...set].sort((x, y) => x - y)
  const parts: string[] = []
  for (let i = 0; i < sorted.length; ) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++
    parts.push(j > i ? `${sorted[i]}-${sorted[j]}` : String(sorted[i]))
    i = j + 1
  }
  return parts.join(',')
}

/** Liste canonique à partir d'un texte brut ; null si non reconnue. */
export function canonicalVlans(spec: string): string | null {
  const set = parseVlanList(spec)
  return set === null ? null : formatVlanSet(set)
}

/** Ensemble développé d'une liste canonique (« all » = 1-4094). */
export function expandVlans(canonical: string): Set<number> {
  const set = parseVlanList(canonical)
  if (set === 'all' || set === null) return new Set(Array.from({ length: MAX_VLAN }, (_, i) => i + 1))
  return set
}

// ---- adresses IPv4 --------------------------------------------------------------------------------------------------------

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
const isOctets = (m: RegExpExecArray) => m.slice(1).every((o) => Number(o) <= 255)

/** « 255.255.255.0 » → 24 ; null si ce n'est pas un masque contigu valide. */
export function maskToPrefix(mask: string): number | null {
  const m = IPV4.exec(mask.trim())
  if (!m || !isOctets(m)) return null
  const n = ((Number(m[1]) << 24) | (Number(m[2]) << 16) | (Number(m[3]) << 8) | Number(m[4])) >>> 0
  const bits = n.toString(2).padStart(32, '0')
  return /^1*0*$/.test(bits) ? bits.split('1').length - 1 : null
}

/** « 10.10.120.1 » + « 255.255.255.0 » ou « 24 » ou « /24 » → « 10.10.120.1/24 » ; null si invalide. */
export function toCidr(ip: string, maskOrPrefix: string): string | null {
  const a = IPV4.exec(ip.trim())
  if (!a || !isOctets(a)) return null
  const raw = maskOrPrefix.trim().replace(/^\//, '')
  const prefix = /^\d{1,2}$/.test(raw) ? Number(raw) : maskToPrefix(raw)
  if (prefix === null || prefix < 0 || prefix > 32) return null
  return `${a[1]}.${a[2]}.${a[3]}.${a[4]}`.replace(/\b0+(\d)/g, '$1') + `/${prefix}`
}

export const sortedUnique = (xs: string[]) => [...new Set(xs)].sort()
