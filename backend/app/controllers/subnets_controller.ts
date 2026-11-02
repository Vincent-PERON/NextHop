import type { HttpContext } from '@adonisjs/core/http'
import ResourceController from '#controllers/resource_controller'
import Subnet from '#models/subnet'
import Site from '#models/site'
import IpAddress from '#models/ip_address'
import { subnetCreateValidator, subnetUpdateValidator, splitValidator } from '#validators/ipam'
import { cidrString, formatIp, parseCidr, splitCidr, usableRange } from '#services/ip'
import { assertMaskLimits, createSubnet, normalizeNetworkFields, splitSubnet, subnetUsage, withSubnetLock } from '#services/subnet_service'
import AuditLog from '#models/audit_log'
import { unprocessable } from '#exceptions/unprocessable'
import { audit } from '#services/audit'
import { escapeLike } from '#services/text'
import { assertPermits, authorize, findScoped } from '#services/access'
import { columnGetter } from '#controllers/resource_controller'
import { forbidden } from '#exceptions/unprocessable'

export default class SubnetsController extends ResourceController {
  protected model = Subnet
  protected entity = 'subnet'
  protected validator = subnetUpdateValidator
  protected hasSlug = false
  protected searchColumns = ['name', 'description']
  protected defaultSort = 'network_start'
  protected filters = { site_id: 'site_id', version: 'version' }

  protected preloads = ['vlan']

  /** Recherche aussi par initiales / nom du site auquel appartient le sous-réseau. */
  protected extraSearch(sub: any, q: string) {
    const like = `%${escapeLike(q)}%`
    sub.orWhereIn('site_id', (s: any) => s.from('sites').select('id').whereILike('initials', like).orWhereILike('name', like))
  }

  protected decorate(q: any) {
    q.withCount('ipAddresses', (c: any) => c.as('used'))
  }

  protected async auditLabel(row: Subnet) {
    return row.cidr
  }
  protected auditSubnetId() {
    return null
  }

  protected async prepare(payload: Record<string, any>, existing?: Subnet) {
    if (existing) {
      const c = { version: existing.version, mask: existing.mask, start: existing.networkStart, end: existing.networkEnd }
      normalizeNetworkFields(c, payload)
    }
    return payload
  }

  /** Historique des ajouts / modifications / suppressions d'adresses IP du sous-réseau. */
  async changelog(ctx: HttpContext) {
    const { params, request } = ctx
    await findScoped(ctx, Subnet, 'subnet', 'view', params.id)
    // L'historique reprend le contenu des adresses : impossible à filtrer par contraintes, donc réservé aux droits sans restriction
    const ipGrant = await authorize(ctx, 'view', 'ip_address')
    if (ipGrant.sets !== null) forbidden("L'historique n'est pas disponible avec une autorisation restreinte sur les adresses IP.")
    const { page = 1, per_page = 50 } = request.qs()
    const result = await AuditLog.query()
      .where('subnet_id', params.id)
      .where('entity_type', 'ip_address')
      .preload('user', (q) => q.select('id', 'email'))
      .orderBy('id', 'desc')
      .paginate(Math.max(Number(page) || 1, 1), Math.min(Math.max(Number(per_page) || 50, 1), 200))
    return {
      data: result.all().map((l) => ({
        id: l.id,
        action: l.action,
        entity_id: l.entityId,
        changes: l.changes,
        user: l.user?.email ?? null,
        created_at: l.createdAt,
      })),
      meta: result.getMeta(),
    }
  }

  protected serializeRow(row: Subnet) {
    const out: any = row.serialize()
    out.used = Number(row.$extras.used ?? 0)
    return out
  }

  async show(ctx: HttpContext) {
    const { query } = await this.scoped(ctx, 'view', true)
    const subnet = await query.where('subnets.id', ctx.params.id).preload('site').preload('vlan').firstOrFail()
    return { ...subnet.serialize(), usage: await subnetUsage(subnet) }
  }

  async store(ctx: HttpContext) {
    const grant = await authorize(ctx, 'add', 'subnet')
    const payload = await ctx.request.validateUsing(subnetCreateValidator)
    assertPermits(grant, 'subnet', columnGetter({ siteId: payload.siteId, vlanId: payload.vlanId ?? null, version: parseCidr(payload.cidr)?.version }))
    const c = parseCidr(payload.cidr)
    if (!c) return unprocessable('CIDR invalide (adresse réseau attendue, ex. 10.0.0.0/24).')
    assertMaskLimits(c)
    if (!(await Site.find(payload.siteId))) return unprocessable('Site introuvable.')
    const { siteId, cidr: _cidr, ...meta } = payload
    normalizeNetworkFields(c, meta)
    const subnet = await withSubnetLock((trx) => createSubnet(siteId, c, meta, trx))
    await audit(ctx, 'create', 'subnet', subnet.id, { cidr: cidrString(c), site_id: siteId })
    ctx.response.status(201)
    return this.serializeRow(await this.query().where('id', subnet.id).firstOrFail())
  }

  async free(ctx: HttpContext) {
    const { params, request } = ctx
    const subnet = await findScoped(ctx, Subnet, 'subnet', 'view', params.id)
    const count = Math.min(Math.max(Number(request.input('count', 1)) || 1, 1), 50)
    const range = usableRange({ version: subnet.version, mask: subnet.mask, start: subnet.networkStart, end: subnet.networkEnd })
    const used = await IpAddress.query().where('subnet_id', subnet.id).orderBy('address').select('address')
    const usedSet = new Set(used.map((u) => u.address))
    const out: string[] = []
    // parcours linéaire borné : suffisant, car on s'arrête dès `count` adresses libres trouvées
    for (let a = range.first, steps = 0; a <= range.last && out.length < count && steps < 200000; a++, steps++) {
      if (!usedSet.has(a)) out.push(formatIp(a, subnet.version))
    }
    return { free: out }
  }

  async map(ctx: HttpContext) {
    const subnet = await findScoped(ctx, Subnet, 'subnet', 'view', ctx.params.id)
    const range = usableRange({ version: subnet.version, mask: subnet.mask, start: subnet.networkStart, end: subnet.networkEnd })
    const size = range.last - range.first + 1n
    if (subnet.version !== 4 || size > 4096n) return { too_large: true }
    const rows = await IpAddress.query().where('subnet_id', subnet.id).select('id', 'address', 'state', 'hostname')
    return {
      too_large: false,
      first: formatIp(range.first, 4),
      size: Number(size),
      cells: rows.map((r) => ({ offset: Number(r.address - range.first), state: r.state, id: r.id, hostname: r.hostname })),
    }
  }

  /** Remplace un sous-réseau par ses parties ; les adresses IP sont reportées dans la partie qui les contient. */
  async split(ctx: HttpContext) {
    const subnet = await findScoped(ctx, Subnet, 'subnet', 'split', ctx.params.id)
    const { mask, create } = await ctx.request.validateUsing(splitValidator)
    if (mask <= subnet.mask || mask - subnet.mask > 8) return unprocessable('Le nouveau masque doit être plus long (8 bits maximum de différence).')
    const parts = splitCidr({ version: subnet.version, mask: subnet.mask, start: subnet.networkStart, end: subnet.networkEnd }, mask, 256)
    if (!parts.length) return unprocessable('Masque invalide.')
    if (!create) return { subnets: parts.map(cidrString) }

    const created = await splitSubnet(subnet, parts)
    await audit(ctx, 'update', 'subnet', subnet.id, { split_into: created.length, mask, from: subnet.cidr })
    ctx.response.status(201)
    return { subnets: created.map((s) => s.cidr), ids: created.map((s) => s.id) }
  }

  async destroy(ctx: HttpContext) {
    const row = await findScoped(ctx, Subnet, 'subnet', 'delete', ctx.params.id)
    await this.beforeDelete(row)
    const n = await IpAddress.query().where('subnet_id', row.id).count('* as n').first()
    await row.delete()
    await audit(ctx, 'delete', 'subnet', row.id, { label: row.cidr, values: { cidr: row.cidr }, deleted_addresses: Number(n?.$extras.n ?? 0) })
    return ctx.response.noContent()
  }
}
