import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import Site from '#models/site'
import Subnet from '#models/subnet'
import IpAddress from '#models/ip_address'
import { formatIp, parseIp, usableRange, type ParsedCidr } from '#services/ip'
import { conflict, unprocessable } from '#exceptions/unprocessable'

export interface SubnetMeta {
  gateway?: string | null
  vlanId?: number | null
  name?: string | null
  description?: string | null
  isPool?: boolean
  pingSubnet?: boolean
  discoverSubnet?: boolean
  resolveDns?: boolean
  scanDeviceId?: number | null
}

export function assertMaskLimits(c: ParsedCidr) {
  if (c.version === 4 && c.mask < 8) unprocessable('Masque IPv4 minimum : /8.')
  if (c.version === 6 && c.mask < 16) unprocessable('Masque IPv6 minimum : /16.')
}

/** Contrôle et normalise la passerelle : adresse utilisable du sous-réseau. */
export function normalizeNetworkFields<T extends { gateway?: string | null }>(c: ParsedCidr, meta: T): T {
  if (meta.gateway) {
    const g = parseIp(meta.gateway)
    if (!g || g.version !== c.version) return unprocessable('Passerelle invalide pour ce sous-réseau.')
    const r = usableRange(c)
    if (g.value < r.first || g.value > r.last) return unprocessable('La passerelle doit être une adresse utilisable du sous-réseau.')
    meta.gateway = formatIp(g.value, c.version)
  }
  return meta
}

const LOCK = 'ipam_subnet_write'

/** Sérialise les écritures de sous-réseaux (le contrôle de chevauchement doit voir l'état à jour). */
export async function withSubnetLock<T>(fn: (trx: TransactionClientContract) => Promise<T>): Promise<T> {
  return db.transaction(async (trx) => {
    const res = await trx.rawQuery('SELECT GET_LOCK(?, 10) AS ok', [LOCK])
    const row = (Array.isArray(res[0]) ? res[0][0] : res[0]) as { ok: number | null }
    if (row?.ok !== 1) return unprocessable('Serveur occupé, réessayez.')
    try {
      return await fn(trx)
    } finally {
      await trx.rawQuery('SELECT RELEASE_LOCK(?)', [LOCK])
    }
  })
}

/** Refuse tout sous-réseau qui empiète sur un autre (tous sites confondus, sans VRF). */
export async function assertNoOverlap(c: ParsedCidr, trx: TransactionClientContract, ignoreId?: number) {
  const clash = await Subnet.query({ client: trx })
    .where('version', c.version)
    .where('network_start', '<=', c.end.toString())
    .where('network_end', '>=', c.start.toString())
    .if(ignoreId, (q) => q.whereNot('id', ignoreId!))
    .preload('site')
    .first()
  if (!clash) return
  const same = clash.networkStart === c.start && clash.mask === c.mask
  const where = `site « ${clash.site.name} »`
  return conflict(
    same
      ? `Ce sous-réseau existe déjà (${where}).`
      : `Ce sous-réseau empiète sur ${clash.cidr} (${where}) : deux sous-réseaux ne peuvent pas se chevaucher.`
  )
}

export async function createSubnet(siteId: number, c: ParsedCidr, meta: SubnetMeta, trx: TransactionClientContract, ignoreId?: number) {
  await Site.query({ client: trx }).where('id', siteId).firstOrFail()
  await assertNoOverlap(c, trx, ignoreId)
  return Subnet.create({ siteId, version: c.version, networkStart: c.start, networkEnd: c.end, mask: c.mask, ...meta }, { client: trx })
}

export async function subnetUsage(subnet: Subnet) {
  const range = usableRange({ version: subnet.version, mask: subnet.mask, start: subnet.networkStart, end: subnet.networkEnd })
  const total = range.last - range.first + 1n
  const row = await IpAddress.query().where('subnet_id', subnet.id).count('* as n').first()
  const used = Number(row?.$extras.n ?? 0)
  const percent = total > 0n ? Math.min(100, Number((BigInt(used) * 10000n) / total) / 100) : 0
  return {
    used,
    free: (total > BigInt(used) ? total - BigInt(used) : 0n).toString(),
    total: total.toString(),
    percent,
    first: formatIp(range.first, subnet.version),
    last: formatIp(range.last, subnet.version),
  }
}

/** Remplace `subnet` par `parts` ; les adresses IP sont reportées dans la partie qui les contient. */
export async function splitSubnet(subnet: Subnet, parts: ParsedCidr[]): Promise<Subnet[]> {
  // Adresses qui deviendraient « réseau » ou « broadcast » d'une partie : découpage refusé
  const edges: string[] = []
  for (const p of parts) {
    const u = usableRange(p)
    if (u.first > p.start) edges.push(p.start.toString())
    if (u.last < p.end) edges.push(p.end.toString())
  }
  const blocked = edges.length ? await IpAddress.query().where('subnet_id', subnet.id).whereIn('address', edges).first() : null
  if (blocked) {
    return unprocessable(`Découpage impossible : ${formatIp(blocked.address, subnet.version)} deviendrait l'adresse réseau ou broadcast d'un sous-réseau.`)
  }

  return withSubnetLock(async (trx) => {
    const meta = {
      description: `Issu de ${subnet.cidr}`,
      vlanId: subnet.vlanId,
      isPool: subnet.isPool,
      pingSubnet: subnet.pingSubnet,
      discoverSubnet: subnet.discoverSubnet,
      resolveDns: subnet.resolveDns,
      scanDeviceId: subnet.scanDeviceId,
    }
    const out: Subnet[] = []
    for (const p of parts) {
      const child = await createSubnet(subnet.siteId, p, meta, trx, subnet.id)
      await IpAddress.query({ client: trx })
        .where('subnet_id', subnet.id)
        .whereBetween('address', [p.start.toString(), p.end.toString()])
        .update({ subnet_id: child.id })
      out.push(child)
    }
    await Subnet.query({ client: trx }).where('id', subnet.id).delete()
    return out
  })
}
