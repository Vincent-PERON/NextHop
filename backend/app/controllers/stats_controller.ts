import type { HttpContext } from '@adonisjs/core/http'
import Subnet from '#models/subnet'
import Site from '#models/site'
import SiteGroup from '#models/site_group'
import IpAddress from '#models/ip_address'
import Rack from '#models/rack'
import Device from '#models/device'
import { usableRange } from '#services/ip'
import { accessFor, scope } from '#services/access'

export default class StatsController {
  /** Compteurs limités à ce que l'utilisateur peut consulter (les catégories interdites sont omises). */
  async handle(ctx: HttpContext) {
    const access = await accessFor(ctx)
    const count = async (model: { table: string; query: () => any }, type: string) => {
      const grant = access.grant('view', type)
      if (!grant) return undefined
      ;(model as any).boot()
      const row = await scope(model.query(), model.table, type, grant).count('* as n').first()
      return Number(row?.$extras.n ?? 0)
    }
    const counts = {
      sites: await count(Site, 'site'),
      site_groups: await count(SiteGroup, 'site_group'),
      subnets: await count(Subnet, 'subnet'),
      ip_addresses: await count(IpAddress, 'ip_address'),
      racks: await count(Rack, 'rack'),
      devices: await count(Device, 'device'),
    }

    let top: { id: number; cidr: string; name: string | null; used: number; percent: number }[] = []
    const subnetGrant = access.grant('view', 'subnet')
    if (subnetGrant) {
      const busiest = await scope(Subnet.query(), 'subnets', 'subnet', subnetGrant)
        .withCount('ipAddresses', (q) => q.as('used'))
        .orderBy('used', 'desc')
        .limit(50)
      top = busiest
        .map((s) => {
          const r = usableRange({ version: s.version, mask: s.mask, start: s.networkStart, end: s.networkEnd })
          const total = r.last - r.first + 1n
          const used = Number(s.$extras.used ?? 0)
          return { id: s.id, cidr: s.cidr, name: s.name, used, percent: total > 0n ? Math.min(100, Number((BigInt(used) * 10000n) / total) / 100) : 0 }
        })
        .filter((s) => s.used > 0)
        .sort((a, b) => b.percent - a.percent)
        .slice(0, 5)
    }
    return { counts, top_subnets: top }
  }
}
