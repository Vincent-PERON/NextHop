import db from '@adonisjs/lucid/services/db'
import type { HttpContext } from '@adonisjs/core/http'
import ResourceController from '#controllers/resource_controller'
import IpAddress from '#models/ip_address'
import Subnet from '#models/subnet'
import { ipValidator } from '#validators/ipam'
import { formatIp, parseIp, usableRange } from '#services/ip'
import { unprocessable } from '#exceptions/unprocessable'
import { listCustomFields, validateCustomValues } from '#services/custom_fields'

export default class IpAddressesController extends ResourceController {
  protected model = IpAddress
  protected entity = 'ip_address'
  protected validator = ipValidator
  protected hasSlug = false
  protected searchColumns = ['hostname', 'description', 'mac', 'owner']
  protected defaultSort = 'address'
  protected filters = { subnet_id: 'subnet_id', state: 'state', device_id: 'device_id' }

  protected async snapshot(row: IpAddress) {
    const subnet = await Subnet.find(row.subnetId)
    // un champ personnalisé = une clé `cf_<nom>` : l'historique montre chaque changement séparément
    const custom: Record<string, unknown> = {}
    for (const def of await listCustomFields()) custom[`cf_${def.name}`] = row.customFields?.[def.name] ?? null
    return {
      ip: subnet ? formatIp(row.address, subnet.version) : String(row.address),
      hostname: row.hostname,
      description: row.description,
      mac: row.mac,
      owner: row.owner,
      state: row.state,
      note: row.note,
      device_id: row.deviceId,
      exclude_ping: row.excludePing,
      ...custom,
    }
  }
  protected async auditLabel(row: IpAddress) {
    return (await this.snapshot(row)).ip
  }
  protected auditSubnetId(row: IpAddress) {
    return row.subnetId
  }

  protected decorate(q: any) {
    q.select('ip_addresses.*').select(db.raw('(select version from subnets s where s.id = ip_addresses.subnet_id) as version'))
  }

  async index(ctx: HttpContext) {
    // recherche exacte par adresse IP en plus de la recherche textuelle
    const q = String(ctx.request.input('q', '')).trim()
    const ip = q ? parseIp(q) : null
    if (!ip) return super.index(ctx)
    const { query } = await this.scoped(ctx, 'view')
    const rows = await query
      .where('address', ip.value.toString())
      .whereIn('subnet_id', Subnet.query().where('version', ip.version).select('id'))
      .orderBy('address')
      .limit(100)
    return { data: rows.map((r: IpAddress) => this.serializeRow(r)), meta: { total: rows.length } }
  }

  protected async prepare(payload: Record<string, any>, existing?: IpAddress) {
    const subnet = await Subnet.find(payload.subnetId)
    if (!subnet) return unprocessable('Sous-réseau introuvable.')
    const ip = parseIp(payload.ip)
    if (!ip || ip.version !== subnet.version) return unprocessable('Adresse IP invalide pour ce sous-réseau.')
    if (ip.value < subnet.networkStart || ip.value > subnet.networkEnd) return unprocessable('Adresse hors du sous-réseau.')
    const range = usableRange({ version: subnet.version, mask: subnet.mask, start: subnet.networkStart, end: subnet.networkEnd })
    if (ip.value < range.first || ip.value > range.last) return unprocessable('Adresse réseau ou broadcast non utilisable.')
    payload.address = ip.value
    delete payload.ip
    if (payload.mac) payload.mac = payload.mac.toLowerCase().replaceAll('-', ':')
    if (payload.hostname) payload.hostname = payload.hostname.toLowerCase()
    // Champs personnalisés : remplacés en bloc s'ils sont fournis ; à la création, les champs obligatoires sont exigés
    if ('customFields' in payload || !existing) {
      payload.customFields = validateCustomValues(payload.customFields, await listCustomFields())
    }
    return payload
  }
}

