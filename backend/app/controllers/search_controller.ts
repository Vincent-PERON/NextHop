import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import Site from '#models/site'
import Subnet from '#models/subnet'
import IpAddress from '#models/ip_address'
import Rack from '#models/rack'
import Device from '#models/device'
import { escapeLike } from '#services/text'
import { parseIp, formatIp } from '#services/ip'
import { accessFor, scope } from '#services/access'

export default class SearchController {
  /** Recherche globale : chaque catégorie n'est renvoyée que si l'utilisateur peut la consulter, et dans son périmètre. */
  async handle(ctx: HttpContext) {
    const { request } = ctx
    const access = await accessFor(ctx)
    const q = String(request.input('q', '')).trim().slice(0, 100)
    const empty = { sites: [], subnets: [], ips: [], racks: [], devices: [] }
    if (q.length < 2) return empty
    const like = `%${escapeLike(q)}%`
    const ip = parseIp(q)

    const restricted = (model: { table: string }, type: string, query: any) => {
      const grant = access.grant('view', type)
      return grant ? scope(query, model.table, type, grant) : null
    }
    // `where` groupé : les `orWhere` de la recherche ne doivent jamais échapper aux contraintes de périmètre
    const sitesQ = restricted(Site, 'site', Site.query().where((w) => w.whereILike('name', like).orWhereILike('facility', like)))
    const subnetsQ = restricted(
      Subnet,
      'subnet',
      Subnet.query().where((s) => {
        s.whereILike('name', like).orWhereILike('description', like)
        if (ip) s.orWhere((c) => c.where('version', ip.version).where('network_start', '<=', ip.value.toString()).where('network_end', '>=', ip.value.toString()))
      })
    )
    const ipsQ = restricted(
      IpAddress,
      'ip_address',
      IpAddress.query()
        .select('ip_addresses.*')
        .select(db.raw('(select version from subnets s where s.id = ip_addresses.subnet_id) as version'))
        .where((s) => {
          s.whereILike('hostname', like).orWhereILike('description', like).orWhereILike('mac', like).orWhereILike('owner', like)
          if (ip) s.orWhere('address', ip.value.toString())
        })
    )
    const racksQ = restricted(Rack, 'rack', Rack.query().where((w) => w.whereILike('name', like).orWhereILike('facility_id', like)))
    const devicesQ = restricted(
      Device,
      'device',
      Device.query().where((w) => w.whereILike('name', like).orWhereILike('serial', like).orWhereILike('asset_tag', like))
    )

    const [sites, subnets, ips, racks, devices] = await Promise.all([
      sitesQ ? sitesQ.limit(10) : [],
      subnetsQ ? subnetsQ.orderBy('mask', 'desc').limit(10) : [],
      ipsQ ? ipsQ.limit(10) : [],
      racksQ ? racksQ.limit(10) : [],
      devicesQ ? devicesQ.limit(10) : [],
    ])

    return {
      sites: sites.map((s: Site) => ({ id: s.id, name: s.name })),
      subnets: subnets.map((s: Subnet) => ({ id: s.id, cidr: s.cidr, name: s.name, site_id: s.siteId })),
      ips: ips.map((a: IpAddress) => ({ id: a.id, ip: formatIp(a.address, a.$extras.version), hostname: a.hostname, subnet_id: a.subnetId })),
      racks: racks.map((r: Rack) => ({ id: r.id, name: r.name, site_id: r.siteId })),
      devices: devices.map((d: Device) => ({ id: d.id, name: d.name, rack_id: d.rackId })),
    }
  }
}
