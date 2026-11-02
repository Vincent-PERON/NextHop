import type { HttpContext } from '@adonisjs/core/http'
import Site from '#models/site'
import Subnet from '#models/subnet'
import IpAddress from '#models/ip_address'
import Vlan from '#models/vlan'
import Rack from '#models/rack'
import Device from '#models/device'
import PabxCircuit from '#models/pabx_circuit'
import { escapeLike } from '#services/text'
import { parseIp, formatIp } from '#services/ip'
import { accessFor, scope } from '#services/access'
import { isModuleEnabled } from '#services/modules'

const TYPES = ['subnets', 'ips', 'vlans', 'sites', 'racks', 'devices', 'circuits'] as const
type SearchType = (typeof TYPES)[number]
const LIMIT = 500

interface Range {
  version: 4 | 6
  start: bigint
  end: bigint
}

/**
 * Interprète la saisie comme une adresse (une IP), un bloc (10.0.0.0/24, même non aligné) ou un préfixe IPv4
 * (« 192.168 », « 10.20. ») : on cherche alors les sous-réseaux qui recoupent cette plage et les adresses qu'elle contient.
 */
export function searchRange(q: string): Range | null {
  const ip = parseIp(q)
  if (ip) return { version: ip.version, start: ip.value, end: ip.value }

  const cidr = /^([0-9a-fA-F:.]+)\/(\d{1,3})$/.exec(q)
  if (cidr) {
    const base = parseIp(cidr[1])
    const bits = base?.version === 4 ? 32 : 128
    const mask = Number(cidr[2])
    if (!base || mask > bits) return null
    const size = 1n << BigInt(bits - mask)
    const start = (base.value / size) * size
    return { version: base.version, start, end: start + size - 1n }
  }

  // préfixe IPv4 : au moins deux octets, ou un octet suivi d'un point
  const prefix = /^(\d{1,3})((?:\.\d{1,3}){0,2})(\.?)$/.exec(q)
  if (prefix && !parseIp(q)) {
    const octets = [prefix[1], ...prefix[2].split('.').filter(Boolean)].map(Number)
    if (octets.some((o) => o > 255) || (octets.length === 1 && !prefix[3])) return null
    let start = 0n
    let end = 0n
    for (let i = 0; i < 4; i++) {
      start = (start << 8n) | BigInt(octets[i] ?? 0)
      end = (end << 8n) | BigInt(octets[i] ?? 255)
    }
    return { version: 4, start, end }
  }
  return null
}

export default class SearchController {
  /**
   * Recherche globale (page « Recherche » façon phpIPAM) : sous-réseaux, adresses IP, VLAN, sites, racks, équipements, circuits PABX.
   * Chaque catégorie n'est renvoyée que si l'utilisateur peut la consulter, et dans son périmètre.
   * `types` (liste séparée par des virgules) restreint les catégories ; 500 résultats maximum par catégorie.
   */
  async handle(ctx: HttpContext) {
    const access = await accessFor(ctx)
    const q = String(ctx.request.input('q', '')).trim().slice(0, 100)
    const asked = String(ctx.request.input('types', ''))
      .split(',')
      .map((t) => t.trim())
      .filter((t): t is SearchType => (TYPES as readonly string[]).includes(t))
    const wanted = new Set<SearchType>(asked.length ? asked : TYPES)
    const pabxEnabled = await isModuleEnabled('pabx_circuit')
    if (!pabxEnabled) wanted.delete('circuits') // module désactivé : aucune donnée, même si demandé explicitement

    const typeKey: Record<SearchType, string> = { subnets: 'subnet', ips: 'ip_address', vlans: 'vlan', sites: 'site', racks: 'rack', devices: 'device', circuits: 'pabx_circuit' }
    const available = TYPES.filter((t) => access.can('view', typeKey[t]) && (t !== 'circuits' || pabxEnabled))
    const out: Record<SearchType, any[]> = { subnets: [], ips: [], vlans: [], sites: [], racks: [], devices: [], circuits: [] }
    const truncated: Record<SearchType, boolean> = { subnets: false, ips: false, vlans: false, sites: false, racks: false, devices: false, circuits: false }
    const envelope = () => ({ query: q, limit: LIMIT, available, truncated, ...out })
    if (q.length < 2) return envelope()

    const like = `%${escapeLike(q)}%`
    const range = searchRange(q)

    /** Exécute la requête d'une catégorie : droits + contraintes, tri, plafond (LIMIT + 1 pour détecter la troncature). */
    const run = async (type: SearchType, model: { table: string; query: () => any }, build: (query: any) => any) => {
      if (!wanted.has(type)) return [] as any[]
      const grant = access.grant('view', typeKey[type])
      if (!grant) return []
      ;(model as any).boot()
      const rows = await build(scope(model.query(), model.table, typeKey[type], grant)).limit(LIMIT + 1)
      truncated[type] = rows.length > LIMIT
      return rows.slice(0, LIMIT)
    }

    // « where » groupé : les OR de la recherche ne doivent jamais échapper aux contraintes de périmètre
    const subnets = await run('subnets', Subnet, (query) =>
      query
        .where((w: any) => {
          w.whereILike('name', like).orWhereILike('description', like).orWhereILike('gateway', like)
          w.orWhereIn('site_id', (s: any) => s.from('sites').select('id').whereILike('initials', like))
          if (range) w.orWhere((c: any) => c.where('version', range.version).where('network_start', '<=', range.end.toString()).where('network_end', '>=', range.start.toString()))
        })
        .preload('site')
        .preload('vlan')
        .withCount('ipAddresses', (c: any) => c.as('used'))
        .orderBy('site_id')
        .orderBy('version')
        .orderBy('network_start')
    )
    out.subnets = subnets.map((s: Subnet) => ({
      id: s.id,
      cidr: s.cidr,
      name: s.name,
      description: s.description,
      gateway: s.gateway,
      site_id: s.siteId,
      site_name: s.site?.name ?? null,
      vlan: s.vlan ? { vid: s.vlan.vid, name: s.vlan.name } : null,
      used: Number(s.$extras.used ?? 0),
      version: s.version,
      mask: s.mask,
    }))

    const ips = await run('ips', IpAddress, (query) =>
      query
        .where((w: any) => {
          w.whereILike('hostname', like).orWhereILike('description', like).orWhereILike('mac', like).orWhereILike('owner', like).orWhereILike('note', like)
          // valeurs texte des champs personnalisés ; JSON_SEARCH est sensible à la casse : on compare en minuscules des deux côtés
          w.orWhereRaw("JSON_SEARCH(LOWER(custom_fields), 'one', ?) IS NOT NULL", [like.toLowerCase()])
          if (range) {
            w.orWhere((c: any) =>
              c
                .where('address', '>=', range.start.toString())
                .where('address', '<=', range.end.toString())
                .whereIn('subnet_id', Subnet.query().where('version', range.version).select('id'))
            )
          }
        })
        .preload('subnet', (s: any) => s.preload('site'))
        .orderBy('subnet_id')
        .orderBy('address')
    )
    out.ips = ips.map((a: IpAddress) => ({
      id: a.id,
      ip: a.subnet ? formatIp(a.address, a.subnet.version) : String(a.address),
      hostname: a.hostname,
      description: a.description,
      mac: a.mac,
      owner: a.owner,
      state: a.state,
      last_seen: a.lastSeen,
      custom_fields: a.customFields,
      subnet_id: a.subnetId,
      subnet_cidr: a.subnet?.cidr ?? null,
      subnet_name: a.subnet?.name ?? null,
      site_id: a.subnet?.siteId ?? null,
      site_name: a.subnet?.site?.name ?? null,
    }))

    const vlans = await run('vlans', Vlan, (query) =>
      query
        .where((w: any) => w.whereILike('name', like).orWhereILike('description', like).orWhereRaw('CAST(vid AS CHAR) LIKE ?', [like]))
        .withCount('subnets', (c: any) => c.as('subnet_count'))
        .orderBy('vid')
    )
    out.vlans = vlans.map((v: Vlan) => ({ id: v.id, vid: v.vid, name: v.name, description: v.description, subnet_count: Number(v.$extras.subnet_count ?? 0) }))

    const sites = await run('sites', Site, (query) =>
      query
        .where((w: any) => w.whereILike('name', like).orWhereILike('initials', like).orWhereILike('facility', like).orWhereILike('description', like).orWhereILike('physical_address', like))
        .preload('siteGroup')
        .orderBy('name')
    )
    out.sites = sites.map((s: Site) => ({ id: s.id, name: s.name, initials: s.initials, status: s.status, facility: s.facility, description: s.description, site_group_name: s.siteGroup?.name ?? null }))

    const racks = await run('racks', Rack, (query) =>
      query
        .where((w: any) => w.whereILike('name', like).orWhereILike('facility_id', like).orWhereILike('serial', like).orWhereILike('asset_tag', like))
        .preload('site')
        .orderBy('name')
    )
    out.racks = racks.map((r: Rack) => ({ id: r.id, name: r.name, status: r.status, u_height: r.uHeight, site_id: r.siteId, site_name: r.site?.name ?? null }))

    const devices = await run('devices', Device, (query) =>
      query
        .where((w: any) =>
          w.whereILike('name', like).orWhereILike('serial', like).orWhereILike('asset_tag', like).orWhereILike('management_ip', like).orWhereILike('description', like)
        )
        .preload('kind')
        .preload('role')
        .preload('site')
        .preload('rack')
        .orderBy('name')
    )
    out.devices = devices.map((d: Device) => ({
      id: d.id,
      name: d.name,
      status: d.status,
      management_ip: d.managementIp,
      serial: d.serial,
      kind: d.kind?.name ?? null,
      role: d.role?.name ?? null,
      site_id: d.siteId,
      site_name: d.site?.name ?? null,
      rack_id: d.rackId,
      rack_name: d.rack?.name ?? null,
    }))

    const circuits = await run('circuits', PabxCircuit, (query) =>
      query
        .where((w: any) => {
          w.whereILike('name', like).orWhereILike('pabx_port', like).orWhereILike('endpoint_label', like).orWhereILike('description', like)
          w.orWhereHas('hops', (h: any) => h.where((hw: any) => hw.whereILike('rack_label', like).orWhereILike('port', like)))
        })
        .preload('hops', (h: any) => h.orderBy('position'))
        .orderBy('name')
    )
    out.circuits = circuits.map((c: PabxCircuit) => ({
      id: c.id,
      name: c.name,
      pabx_port: c.pabxPort,
      endpoint_label: c.endpointLabel,
      description: c.description,
      chain: c.hops.map((h) => `${h.rackLabel}/${h.port}`).join(' → '),
    }))

    return envelope()
  }
}
