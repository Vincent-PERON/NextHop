import type { DumpRow, ParsedDump } from '#services/phpipam_import/dump_parser'
import type { SqlLiteral } from '#services/phpipam_import/tokenizer'

/**
 * Normalise les lignes brutes d'un dump phpIPAM (`ParsedDump`) en un jeu de données prêt à être
 * écrit dans le schéma NextHop. Module pur : aucun accès base de données ici (voir importer.ts pour
 * l'écriture, et le contrôleur pour les vérifications qui nécessitent l'état actuel de la base,
 * comme le chevauchement de sous-réseaux contre l'existant).
 *
 * Aucun dump phpIPAM réel n'a pu être fourni pour vérifier les noms exacts de colonnes : chaque champ
 * est résolu via une liste de noms candidats (`pick`), pour encaisser les variations selon la version
 * de phpIPAM. Une colonne absente du dump est simplement traitée comme vide, jamais une erreur — voir
 * `dump_parser.ts` pour la whitelist de tables (même logique de tolérance).
 */

export type IpState = 'active' | 'reserved' | 'offline' | 'dhcp'

export interface ImportWarning {
  entity: 'section' | 'subnet' | 'ip_address' | 'vlan' | 'device' | 'custom_field'
  sourceId: string | number
  message: string
  severity: 'warning' | 'skip'
}

export type SiteKind = 'site' | 'group' | 'both'

export interface NormalizedSite {
  sourceSectionId: number
  name: string
  kind: SiteKind
  parentSourceSectionId: number | null
}

export interface NormalizedVlan {
  sourceVlanId: number
  vid: number
  name: string
  description: string | null
}

export interface NormalizedSubnet {
  sourceSubnetId: number
  sourceSectionId: number | null
  version: 4 | 6
  networkStart: bigint
  networkEnd: bigint
  mask: number
  description: string | null
  gateway: string | null
  sourceVlanId: number | null
  isPool: boolean
  pingSubnet: boolean
  discoverSubnet: boolean
  resolveDns: boolean
}

export interface NormalizedIpAddress {
  sourceIpId: number
  sourceSubnetId: number
  address: bigint
  hostname: string | null
  description: string | null
  mac: string | null
  owner: string | null
  tag: string | null
  note: string | null
  sourceDeviceId: number | null
  excludePing: boolean
  customFieldValues: Record<string, string>
}

export interface NormalizedDevice {
  sourceDeviceId: number
  name: string | null
  managementIp: string | null
  sourceSectionId: number | null
  description: string | null
}

export interface CustomFieldColumn {
  column: string
  nonEmptyCount: number
  suggestedType: 'text' | 'longtext'
}

export interface ImportDataset {
  sites: NormalizedSite[]
  vlans: NormalizedVlan[]
  subnets: NormalizedSubnet[]
  ipAddresses: NormalizedIpAddress[]
  devices: NormalizedDevice[]
  customFieldColumns: CustomFieldColumn[]
  tagCounts: Record<string, number>
  subnetsIgnoredAsFolders: number
  ignoredTables: string[]
  unparsableRowCount: number
  warnings: ImportWarning[]
}

// --- Lecture défensive des colonnes ------------------------------------------------------------

function pick(row: DumpRow, candidates: string[]): SqlLiteral | undefined {
  for (const c of candidates) if (row[c] !== undefined) return row[c]
  return undefined
}

function toStr(v: SqlLiteral | undefined): string | null {
  if (v === undefined || v === null || (typeof v === 'object' && 'kind' in v)) return null
  const s = String(v).trim()
  return s === '' ? null : s
}

function toBigInt(v: SqlLiteral | undefined): bigint | null {
  if (v === undefined || v === null || (typeof v === 'object' && 'kind' in v)) return null
  try {
    return BigInt(typeof v === 'number' ? Math.trunc(v) : v.trim())
  } catch {
    return null
  }
}

function toNumber(v: SqlLiteral | undefined): number | null {
  if (v === undefined || v === null || (typeof v === 'object' && 'kind' in v)) return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

function toBool(v: SqlLiteral | undefined): boolean {
  if (v === undefined || v === null) return false
  if (typeof v === 'object') return false
  return v === 1 || v === '1' || String(v).toLowerCase() === 'yes'
}

// --- Colonnes cœur connues (par table), pour distinguer les champs personnalisés phpIPAM -------

const IPADDRESS_CORE_COLUMNS = new Set([
  'id',
  'subnetid',
  'subnet_id',
  'ip_addr',
  'ip',
  'ip_address',
  'hostname',
  'description',
  'mac',
  'owner',
  'tag',
  'state',
  'note',
  'notes',
  'deviceid',
  'device_id',
  'switch',
  'port',
  'excludeping',
  'exclude_ping',
  'is_gateway',
  'isgateway',
  'ptr',
  'ptrignore',
  'lastseen',
  'last_seen',
  'editdate',
  'edit_date',
])

// --- Sections → sites / groupes de sites --------------------------------------------------------

function mapSections(rows: DumpRow[], subnetSectionIds: Set<number>, warnings: ImportWarning[]): NormalizedSite[] {
  const parsed = rows
    .map((r) => ({
      id: toNumber(pick(r, ['id'])),
      name: toStr(pick(r, ['name'])) ?? '',
      parent: toNumber(pick(r, ['masterSection', 'master_section', 'parentId', 'parent_id'])),
    }))
    .filter((s): s is { id: number; name: string; parent: number | null } => s.id !== null)

  const childrenOf = new Set<number>()
  for (const s of parsed) if (s.parent) childrenOf.add(s.parent)

  return parsed.map((s): NormalizedSite => {
    const hasChildren = childrenOf.has(s.id)
    const hasDirectSubnets = subnetSectionIds.has(s.id)
    let kind: SiteKind = 'site'
    if (hasChildren && hasDirectSubnets) {
      kind = 'both'
      warnings.push({
        entity: 'section',
        sourceId: s.id,
        message: `Section « ${s.name} » : contient à la fois des sous-sections et des sous-réseaux directs, importée comme site ET comme groupe de sites.`,
        severity: 'warning',
      })
    } else if (hasChildren) {
      kind = 'group'
    }
    return { sourceSectionId: s.id, name: s.name || `Section ${s.id}`, kind, parentSourceSectionId: s.parent || null }
  })
}

// --- VLANs -----------------------------------------------------------------------------------

function mapVlans(rows: DumpRow[], warnings: ImportWarning[]): { vlans: NormalizedVlan[]; aliasToWinner: Map<number, number> } {
  const vlans: NormalizedVlan[] = []
  const winnerByVid = new Map<number, number>() // vid -> sourceVlanId du gagnant
  const aliasToWinner = new Map<number, number>() // sourceVlanId perdant -> sourceVlanId gagnant

  for (const r of rows) {
    const sourceVlanId = toNumber(pick(r, ['vlanId', 'vlan_id', 'id']))
    const vid = toNumber(pick(r, ['number', 'vid']))
    const name = toStr(pick(r, ['name'])) ?? `VLAN ${vid ?? sourceVlanId}`
    if (sourceVlanId === null || vid === null) continue
    if (vid < 1 || vid > 4094) {
      warnings.push({ entity: 'vlan', sourceId: sourceVlanId, message: `VLAN « ${name} » : identifiant ${vid} hors limites (1-4094), ignoré.`, severity: 'skip' })
      continue
    }
    const existingWinner = winnerByVid.get(vid)
    if (existingWinner !== undefined) {
      aliasToWinner.set(sourceVlanId, existingWinner)
      warnings.push({
        entity: 'vlan',
        sourceId: sourceVlanId,
        message: `VLAN ${vid} (« ${name} ») : doublon d'un VLAN déjà importé sous ce numéro, fusionné (vérifier manuellement si les domaines diffèrent).`,
        severity: 'warning',
      })
      continue
    }
    winnerByVid.set(vid, sourceVlanId)
    vlans.push({ sourceVlanId, vid, name, description: toStr(pick(r, ['description'])) })
  }
  return { vlans, aliasToWinner }
}

// --- Sous-réseaux ------------------------------------------------------------------------------

function subnetVersion(networkStart: bigint, mask: number): 4 | 6 {
  return mask <= 32 && networkStart < 2n ** 32n ? 4 : 6
}

function maskLimitOk(version: 4 | 6, mask: number): boolean {
  return version === 4 ? mask >= 8 && mask <= 32 : mask >= 16 && mask <= 128
}

function mapSubnets(
  rows: DumpRow[],
  gatewayBySubnet: Map<number, string>,
  vlanAlias: Map<number, number>,
  warnings: ImportWarning[]
): { subnets: NormalizedSubnet[]; subnetsIgnoredAsFolders: number; subnetSectionIds: Set<number> } {
  const subnetSectionIds = new Set<number>()
  let subnetsIgnoredAsFolders = 0

  const candidates: NormalizedSubnet[] = []
  for (const r of rows) {
    const sourceSubnetId = toNumber(pick(r, ['id']))
    if (sourceSubnetId === null) continue
    if (toBool(pick(r, ['isFolder', 'is_folder']))) {
      subnetsIgnoredAsFolders++
      continue
    }
    const networkStart = toBigInt(pick(r, ['subnet', 'network']))
    const mask = toNumber(pick(r, ['mask']))
    if (networkStart === null || mask === null) {
      warnings.push({ entity: 'subnet', sourceId: sourceSubnetId, message: `Sous-réseau #${sourceSubnetId} : adresse réseau ou masque illisible, ignoré.`, severity: 'skip' })
      continue
    }
    const version = subnetVersion(networkStart, mask)
    if (!maskLimitOk(version, mask)) {
      warnings.push({
        entity: 'subnet',
        sourceId: sourceSubnetId,
        message: `Sous-réseau #${sourceSubnetId} : masque /${mask} hors limites autorisées (min /${version === 4 ? 8 : 16}), ignoré.`,
        severity: 'skip',
      })
      continue
    }
    const bits = version === 4 ? 32n : 128n
    const networkEnd = networkStart + 2n ** (bits - BigInt(mask)) - 1n
    const sectionId = toNumber(pick(r, ['sectionId', 'section_id']))
    if (sectionId !== null) subnetSectionIds.add(sectionId)
    let vlanId = toNumber(pick(r, ['vlanId', 'vlan_id']))
    if (vlanId !== null) vlanId = vlanAlias.get(vlanId) ?? vlanId

    candidates.push({
      sourceSubnetId,
      sourceSectionId: sectionId,
      version,
      networkStart,
      networkEnd,
      mask,
      description: toStr(pick(r, ['description'])),
      gateway: toStr(pick(r, ['gateway'])) ?? gatewayBySubnet.get(sourceSubnetId) ?? null,
      sourceVlanId: vlanId,
      isPool: toBool(pick(r, ['isPool', 'is_pool'])),
      pingSubnet: toBool(pick(r, ['pingSubnet', 'ping_subnet'])),
      discoverSubnet: toBool(pick(r, ['discoverSubnet', 'discover_subnet'])),
      resolveDns: toBool(pick(r, ['resolveDNS', 'resolveDns', 'resolve_dns'])),
    })
  }

  // phpIPAM tolère l'imbrication/chevauchement de sous-réseaux ; NextHop l'interdit globalement
  // (pas de VRF) : on privilégie le plus spécifique (masque le plus grand) en cas de conflit.
  candidates.sort((a, b) => b.mask - a.mask || a.sourceSubnetId - b.sourceSubnetId)
  const accepted: NormalizedSubnet[] = []
  for (const c of candidates) {
    const conflict = accepted.find((a) => a.version === c.version && a.networkStart <= c.networkEnd && a.networkEnd >= c.networkStart)
    if (conflict) {
      warnings.push({
        entity: 'subnet',
        sourceId: c.sourceSubnetId,
        message: `Sous-réseau #${c.sourceSubnetId} (/${c.mask}) : chevauche un sous-réseau déjà retenu (#${conflict.sourceSubnetId}, /${conflict.mask}), ignoré. NextHop n'autorise pas les sous-réseaux imbriqués/superposés.`,
        severity: 'skip',
      })
      continue
    }
    accepted.push(c)
  }
  // Ordre d'origine plus lisible dans le rapport que le tri par masque.
  accepted.sort((a, b) => a.sourceSubnetId - b.sourceSubnetId)

  return { subnets: accepted, subnetsIgnoredAsFolders, subnetSectionIds }
}

// --- Adresses IP -------------------------------------------------------------------------------

const HOSTNAME_RE = /^(?=.{1,253}$)([a-zA-Z0-9]([a-zA-Z0-9_-]{0,61}[a-zA-Z0-9])?)(\.[a-zA-Z0-9]([a-zA-Z0-9_-]{0,61}[a-zA-Z0-9])?)*$/
const MAC_RE = /^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$/

function normalizeMacLoose(input: string): string | null {
  const hex = input.replace(/[^0-9a-fA-F]/g, '')
  if (hex.length !== 12) return null
  return hex.match(/.{2}/g)!.join(':').toLowerCase()
}

function mapIpAddresses(
  rows: DumpRow[],
  acceptedSubnetIds: Set<number>,
  warnings: ImportWarning[]
): { ipAddresses: NormalizedIpAddress[]; gatewayBySubnet: Map<number, string>; tagCounts: Record<string, number>; customFieldColumns: CustomFieldColumn[] } {
  const ipAddresses: NormalizedIpAddress[] = []
  const gatewayBySubnet = new Map<number, string>()
  const tagCounts: Record<string, number> = {}
  const extraColumnStats = new Map<string, { nonEmptyCount: number; maxLength: number }>()

  for (const r of rows) {
    const sourceIpId = toNumber(pick(r, ['id']))
    const sourceSubnetId = toNumber(pick(r, ['subnetId', 'subnet_id']))
    const address = toBigInt(pick(r, ['ip_addr', 'ip', 'ip_address']))
    if (sourceIpId === null || sourceSubnetId === null || address === null) continue

    if (toBool(pick(r, ['is_gateway', 'isGateway']))) {
      const formatted = toStr(pick(r, ['ip_addr', 'ip', 'ip_address']))
      if (formatted) gatewayBySubnet.set(sourceSubnetId, formatted)
    }

    if (!acceptedSubnetIds.has(sourceSubnetId)) {
      warnings.push({ entity: 'ip_address', sourceId: sourceIpId, message: `Adresse IP #${sourceIpId} : sous-réseau parent non importé, ignorée.`, severity: 'skip' })
      continue
    }

    let hostname = toStr(pick(r, ['hostname']))
    if (hostname && !HOSTNAME_RE.test(hostname)) {
      warnings.push({ entity: 'ip_address', sourceId: sourceIpId, message: `Adresse IP #${sourceIpId} : nom d'hôte « ${hostname} » invalide, ignoré (le reste de la ligne est importé).`, severity: 'warning' })
      hostname = null
    }

    let mac = toStr(pick(r, ['mac']))
    if (mac && !MAC_RE.test(mac)) {
      const normalized = normalizeMacLoose(mac)
      if (normalized) mac = normalized
      else {
        warnings.push({ entity: 'ip_address', sourceId: sourceIpId, message: `Adresse IP #${sourceIpId} : adresse MAC « ${mac} » invalide, ignorée (le reste de la ligne est importé).`, severity: 'warning' })
        mac = null
      }
    }

    let description = toStr(pick(r, ['description']))
    if (description && description.length > 200) {
      warnings.push({ entity: 'ip_address', sourceId: sourceIpId, message: `Adresse IP #${sourceIpId} : description tronquée à 200 caractères.`, severity: 'warning' })
      description = description.slice(0, 200)
    }
    let owner = toStr(pick(r, ['owner']))
    if (owner && owner.length > 100) owner = owner.slice(0, 100)

    const tagRaw = pick(r, ['tag', 'state'])
    const tag = toStr(tagRaw)
    if (tag) tagCounts[tag] = (tagCounts[tag] ?? 0) + 1

    const customFieldValues: Record<string, string> = {}
    for (const [col, val] of Object.entries(r)) {
      if (IPADDRESS_CORE_COLUMNS.has(col.toLowerCase())) continue
      const s = toStr(val)
      if (s === null) continue
      customFieldValues[col] = s
      const stats = extraColumnStats.get(col) ?? { nonEmptyCount: 0, maxLength: 0 }
      stats.nonEmptyCount++
      stats.maxLength = Math.max(stats.maxLength, s.length)
      extraColumnStats.set(col, stats)
    }

    ipAddresses.push({
      sourceIpId,
      sourceSubnetId,
      address,
      hostname,
      description,
      mac,
      owner,
      tag,
      note: toStr(pick(r, ['note', 'notes'])),
      sourceDeviceId: toNumber(pick(r, ['deviceId', 'device_id'])),
      excludePing: toBool(pick(r, ['excludePing', 'exclude_ping'])),
      customFieldValues,
    })
  }

  const customFieldColumns: CustomFieldColumn[] = [...extraColumnStats.entries()].map(([column, s]) => ({
    column,
    nonEmptyCount: s.nonEmptyCount,
    suggestedType: s.maxLength > 255 ? 'longtext' : 'text',
  }))

  return { ipAddresses, gatewayBySubnet, tagCounts, customFieldColumns }
}

// --- Équipements ---------------------------------------------------------------------------------

function mapDevices(rows: DumpRow[]): NormalizedDevice[] {
  return rows
    .map((r) => {
      const sourceDeviceId = toNumber(pick(r, ['id']))
      if (sourceDeviceId === null) return null
      return {
        sourceDeviceId,
        name: toStr(pick(r, ['hostname', 'name'])),
        managementIp: toStr(pick(r, ['ip_addr', 'ip', 'management_ip'])),
        sourceSectionId: toNumber(pick(r, ['sectionId', 'section_id'])),
        description: toStr(pick(r, ['description'])),
      }
    })
    .filter((d): d is NormalizedDevice => d !== null)
}

// --- Suggestion état par défaut (tag phpIPAM → état NextHop) -------------------------------------

/**
 * phpIPAM ne fournit pas le libellé du tag dans `ipaddresses` (juste un id numérique vers une table
 * de tags configurable, hors périmètre de cet import) : ces suggestions sont une estimation
 * conservatrice à partir des identifiants par défaut les plus courants, à ajuster dans l'écran
 * d'aperçu avant de confirmer.
 */
export function suggestIpState(tag: string | null): IpState {
  return tag === '2' ? 'active' : 'reserved'
}

// --- Assemblage ------------------------------------------------------------------------------

export function buildImportDataset(parsed: ParsedDump): ImportDataset {
  const warnings: ImportWarning[] = []

  const vlanRows = parsed.tables.get('vlans') ?? []
  const { vlans, aliasToWinner } = mapVlans(vlanRows, warnings)

  // Deux passes sur les adresses IP : la passerelle (`is_gateway`) et les sous-réseaux acceptés se
  // conditionnent mutuellement (gateway → subnets → IP), donc on calcule d'abord les passerelles
  // sur les lignes brutes, sans dépendre du filtrage des sous-réseaux.
  const ipRows = parsed.tables.get('ipaddresses') ?? []
  const gatewayBySubnet = new Map<number, string>()
  for (const r of ipRows) {
    if (!toBool(pick(r, ['is_gateway', 'isGateway']))) continue
    const subnetId = toNumber(pick(r, ['subnetId', 'subnet_id']))
    const ip = toStr(pick(r, ['ip_addr', 'ip', 'ip_address']))
    if (subnetId !== null && ip) gatewayBySubnet.set(subnetId, ip)
  }

  const subnetRows = parsed.tables.get('subnets') ?? []
  const { subnets, subnetsIgnoredAsFolders, subnetSectionIds } = mapSubnets(subnetRows, gatewayBySubnet, aliasToWinner, warnings)
  const acceptedSubnetIds = new Set(subnets.map((s) => s.sourceSubnetId))

  const { ipAddresses, tagCounts, customFieldColumns } = mapIpAddresses(ipRows, acceptedSubnetIds, warnings)

  const sectionRows = parsed.tables.get('sections') ?? []
  const sites = mapSections(sectionRows, subnetSectionIds, warnings)

  const deviceRows = parsed.tables.get('devices') ?? []
  const devices = mapDevices(deviceRows)

  return {
    sites,
    vlans,
    subnets,
    ipAddresses,
    devices,
    customFieldColumns,
    tagCounts,
    subnetsIgnoredAsFolders,
    ignoredTables: parsed.ignoredTables,
    unparsableRowCount: parsed.unparsableRowCount,
    warnings,
  }
}
