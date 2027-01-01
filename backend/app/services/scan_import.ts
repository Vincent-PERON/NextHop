import { DateTime } from 'luxon'
import IpAddress from '#models/ip_address'
import type Scan from '#models/scan'
import type Subnet from '#models/subnet'
import { formatIp, parseIp } from '#services/ip'
import { permits, type Access } from '#services/access'

export interface ImportableHit {
  ip: string
  mac?: string | null
  hostname?: string | null
}

export interface ImportOptions {
  /** Droits de l'utilisateur à l'origine du scan : le périmètre de ses autorisations est respecté. */
  access: Access
  /** Compléter les MAC / noms d'hôte vides des adresses déjà enregistrées (jamais d'écrasement). */
  fill: boolean
  /** Si défini, seules ces adresses sont créées (import manuel de la sélection). */
  only?: Set<string> | null
  audit: (action: 'create' | 'update', id: number, changes: Record<string, unknown>) => Promise<void>
}

/**
 * Enregistre les hôtes découverts : crée les adresses inconnues (état « actif », sans équipement) et, si demandé,
 * renseigne la MAC et le nom d'hôte manquants des adresses existantes. Une valeur déjà saisie n'est jamais remplacée.
 */
export async function importHits(scan: Scan, subnet: Subnet, hits: ImportableHit[], opts: ImportOptions): Promise<{ created: number; completed: number; handled: Set<string> }> {
  const addGrant = opts.access.grant('add', 'ip_address')
  const changeGrant = opts.fill ? opts.access.grant('change', 'ip_address') : null
  const existing = new Map((await IpAddress.query().where('subnet_id', subnet.id)).map((r) => [r.address.toString(), r]))
  const source = `scan #${scan.id} (${scan.type})`
  let created = 0
  let completed = 0
  const handled = new Set<string>()

  for (const h of hits) {
    const p = parseIp(h.ip)
    if (!p || p.version !== 4) continue
    const row = existing.get(p.value.toString())

    if (!row) {
      if (opts.only && !opts.only.has(h.ip)) continue
      if (!addGrant || !permits(addGrant, 'ip_address', (c) => ({ subnet_id: subnet.id, state: 'active', device_id: null })[c as 'subnet_id'])) continue
      const ipRow = await IpAddress.create({
        subnetId: subnet.id,
        address: p.value,
        hostname: h.hostname ?? null,
        mac: h.mac ?? null,
        state: 'active',
        description: `Découvert (${scan.type})`,
        lastSeen: DateTime.now(),
      })
      await opts.audit('create', ipRow.id, { label: h.ip, values: { ip: h.ip, hostname: h.hostname ?? null, mac: h.mac ?? null, state: 'active', source } })
      existing.set(p.value.toString(), ipRow)
      handled.add(h.ip)
      created++
      continue
    }

    if (!changeGrant || opts.only) continue
    if (!permits(changeGrant, 'ip_address', (c) => ({ id: row.id, subnet_id: row.subnetId, state: row.state, device_id: row.deviceId })[c as 'id'])) continue
    const diff: Record<string, [unknown, unknown]> = {}
    if (!row.mac && h.mac) diff.mac = [null, h.mac]
    if (!row.hostname && h.hostname) diff.hostname = [null, h.hostname]
    if (!Object.keys(diff).length) continue
    if (diff.mac) row.mac = h.mac!
    if (diff.hostname) row.hostname = h.hostname!
    await row.save()
    await opts.audit('update', row.id, { label: formatIp(row.address, 4), diff, source })
    completed++
  }
  return { created, completed, handled }
}
