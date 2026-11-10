import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile } from 'node:fs/promises'
import { reverse } from 'node:dns/promises'
import { DateTime } from 'luxon'
import snmp from 'net-snmp'
import encryption from '@adonisjs/core/services/encryption'
import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import Scan from '#models/scan'
import Subnet from '#models/subnet'
import SnmpDevice from '#models/snmp_device'
import IpAddress from '#models/ip_address'
import AuditLog from '#models/audit_log'
import User from '#models/user'
import { loadAccess } from '#services/access'
import { importHits } from '#services/scan_import'
import { formatIp, usableRange, parseIp } from '#services/ip'

const exec = promisify(execFile)

export type ScanType = 'status' | 'ping' | 'nmap' | 'snmp' | 'ping_snmp'

export interface ScanHit {
  ip: string
  mac?: string | null
  hostname?: string | null
  known: boolean
  /** Présent pour les scans d'état : l'hôte a-t-il répondu ? */
  alive?: boolean
}

export class UserFacingError extends Error {}

const maxHosts = () => env.get('SCAN_MAX_HOSTS', 1024)
const concurrency = () => env.get('SCAN_CONCURRENCY', 32)

async function pool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
  let i = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await worker(items[i++])
  })
  await Promise.all(runners)
}

async function pingHost(ip: string): Promise<boolean> {
  // `ip` provient toujours de formatIp(bigint) : jamais d'une saisie brute ; execFile n'invoque pas de shell.
  const args = process.platform === 'darwin' ? ['-c', '1', '-W', '1000', ip] : ['-c', '1', '-W', '1', ip]
  try {
    await exec('ping', args, { timeout: 4000 })
    return true
  } catch {
    return false
  }
}

async function nmapSweep(subnet: Subnet): Promise<Map<string, string | null>> {
  const cidr = `${formatIp(subnet.networkStart, 4)}/${subnet.mask}`
  let stdout: string
  try {
    ;({ stdout } = await exec('nmap', ['-sn', '-n', '-PE', '-oX', '-', cidr], { timeout: 180_000, maxBuffer: 16 * 1024 * 1024 }))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new UserFacingError("nmap n'est pas installé sur le serveur.")
    throw e
  }
  const found = new Map<string, string | null>()
  for (const block of stdout.split('<host ').slice(1)) {
    if (!/<status state="up"/.test(block)) continue
    const ip = block.match(/<address addr="([0-9.]+)" addrtype="ipv4"/)?.[1]
    if (!ip) continue
    const mac = block.match(/<address addr="([0-9A-Fa-f:]{17})" addrtype="mac"/)?.[1]?.toLowerCase() ?? null
    found.set(ip, mac)
  }
  return found
}

/** Paramètres SNMP de l'équipement de découverte : communauté (v1 / v2c) ou utilisateur USM (v3). */
export type SnmpTarget =
  | { host: string; version: '1' | '2c'; community: string }
  | {
      host: string
      version: '3'
      username: string
      level: 'noAuthNoPriv' | 'authNoPriv' | 'authPriv'
      authProtocol: string | null
      authKey: string | null
      privProtocol: string | null
      privKey: string | null
    }

const SNMP_LEVELS = { noAuthNoPriv: snmp.SecurityLevel.noAuthNoPriv, authNoPriv: snmp.SecurityLevel.authNoPriv, authPriv: snmp.SecurityLevel.authPriv } as const

export function createSnmpSession(target: SnmpTarget, port = 161) {
  const options = { port, timeout: 3000, retries: 1 }
  if (target.version !== '3') {
    return snmp.createSession(target.host, target.community, { ...options, version: target.version === '1' ? snmp.Version1 : snmp.Version2c })
  }
  const user: Record<string, unknown> = { name: target.username, level: SNMP_LEVELS[target.level] }
  if (target.level !== 'noAuthNoPriv') {
    user.authProtocol = (snmp.AuthProtocols as any)[target.authProtocol ?? '']
    user.authKey = target.authKey
  }
  if (target.level === 'authPriv') {
    user.privProtocol = (snmp.PrivProtocols as any)[target.privProtocol ?? '']
    user.privKey = target.privKey
  }
  return snmp.createV3Session(target.host, user as any, { ...options, version: snmp.Version3 })
}

const MAC_RE = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/

function cleanMac(raw: string): string | null {
  const mac = raw
    .toLowerCase()
    .split(':')
    .map((o) => o.padStart(2, '0'))
    .join(':')
  return MAC_RE.test(mac) && mac !== '00:00:00:00:00:00' && mac !== 'ff:ff:ff:ff:ff:ff' ? mac : null
}

/**
 * Table ARP du serveur (IP → MAC). Un ping ou un balayage nmap sans privilèges ne renvoie pas la MAC, mais le noyau
 * l'apprend en contactant l'hôte sur le même réseau local : on la lit ensuite ici. Hôte hors du réseau local
 * (routé, ou conteneur Docker en réseau « bridge ») : aucune entrée, la MAC reste vide.
 */
async function readArpTable(): Promise<Map<string, string>> {
  const table = new Map<string, string>()
  try {
    if (process.platform === 'linux') {
      const text = await readFile('/proc/net/arp', 'utf8')
      for (const line of text.split('\n').slice(1)) {
        const [ip, , flags, mac] = line.trim().split(/\s+/)
        // drapeau 0x2 = entrée complète (voisin résolu)
        if (!ip || !mac || !(parseInt(flags, 16) & 0x2)) continue
        const clean = cleanMac(mac)
        if (clean) table.set(ip, clean)
      }
    } else {
      const { stdout } = await exec('arp', ['-an'], { timeout: 5000 })
      for (const m of stdout.matchAll(/\((\d+\.\d+\.\d+\.\d+)\) at ([0-9a-f:]+)/gi)) {
        const clean = cleanMac(m[2])
        if (clean) table.set(m[1], clean)
      }
    }
  } catch {
    /* table ARP illisible (outil absent, droits) : on se contente des MAC déjà connues */
  }
  return table
}

/** Nom d'hôte par DNS inverse, avec délai maximal : un DNS lent ou muet ne bloque pas le scan. */
async function reverseName(ip: string): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const names = await Promise.race([
      reverse(ip),
      new Promise<string[]>((resolve) => {
        timer = setTimeout(() => resolve([]), 2500)
      }),
    ])
    return names[0]?.replace(/\.$/, '') || null
  } catch {
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

const ARP_TABLE_OID = '1.3.6.1.2.1.4.22.1' // ipNetToMediaTable (IP-MIB) : colonnes 2 = MAC, 4 = type (2 = invalide)

function explainSnmpError(err: Error, host: string): UserFacingError {
  if (/time(d)? ?out/i.test(err.message)) {
    return new UserFacingError(
      `Aucune réponse SNMP de ${host} : vérifiez l'IP de gestion, les identifiants SNMP et que cet équipement autorise le serveur NextHop (accès SNMP, règle de pare-feu).`
    )
  }
  return new UserFacingError(`Erreur SNMP (${host}) : ${err.message}`)
}

/**
 * Table ARP d'un équipement (pare-feu, cœur de réseau…) : IP → MAC. Les entrées invalides sont ignorées.
 * Lue avec la table de l'équipement qui porte l'interface VLAN du sous-réseau : il connaît tous les hôtes de ses VLAN,
 * y compris ceux qui ne sont pas sur le réseau local du serveur NextHop.
 */
export function snmpArpTable(target: SnmpTarget, port = 161): Promise<Map<string, string>> {
  return new Promise((resolve, reject) => {
    let session: ReturnType<typeof createSnmpSession>
    try {
      session = createSnmpSession(target, port)
    } catch (e) {
      reject(new UserFacingError(`Configuration SNMP invalide pour ${target.host} : ${(e as Error).message}`))
      return
    }
    const macs = new Map<string, string>()
    const invalid = new Set<string>()
    session.on('error', () => {})
    session.subtree(
      ARP_TABLE_OID,
      20,
      (varbinds: any[]) => {
        for (const vb of varbinds) {
          if (snmp.isVarbindError(vb)) continue
          // OID = base.colonne.ifIndex.a.b.c.d
          const parts = String(vb.oid).slice(ARP_TABLE_OID.length + 1).split('.')
          const ip = parts.slice(-4).join('.')
          if (parts[0] === '2' && Buffer.isBuffer(vb.value) && vb.value.length === 6) {
            macs.set(ip, [...vb.value].map((b: number) => b.toString(16).padStart(2, '0')).join(':'))
          } else if (parts[0] === '4' && Number(vb.value) === 2) {
            invalid.add(ip)
          }
        }
      },
      (err: Error | null) => {
        session.close()
        if (err) return reject(explainSnmpError(err, target.host))
        for (const ip of invalid) macs.delete(ip)
        resolve(macs)
      }
    )
  })
}

function assertScannable(subnet: Subnet) {
  if (subnet.version !== 4) throw new UserFacingError('Le scan est limité aux sous-réseaux IPv4.')
}

function rangeOf(subnet: Subnet) {
  return usableRange({ version: 4, mask: subnet.mask, start: subnet.networkStart, end: subnet.networkEnd })
}

async function snmpDevice(subnet: Subnet): Promise<SnmpTarget> {
  if (!subnet.scanDeviceId) throw new UserFacingError("Aucun équipement de découverte SNMP n'est défini pour ce sous-réseau.")
  const device = await SnmpDevice.find(subnet.scanDeviceId)
  if (!device) throw new UserFacingError("L'équipement de découverte SNMP de ce sous-réseau n'existe plus.")
  const decrypt = (v: string | null) => (v ? encryption.decrypt<string>(v) : null)
  if (device.snmpVersion === '3') {
    if (!device.snmpV3Username || !device.snmpV3Level) throw new UserFacingError("Configuration SNMP v3 incomplète sur l'équipement de découverte.")
    const authKey = decrypt(device.snmpV3AuthKeyEnc)
    const privKey = decrypt(device.snmpV3PrivKeyEnc)
    if (device.snmpV3Level !== 'noAuthNoPriv' && (!device.snmpV3AuthProtocol || !authKey)) throw new UserFacingError("Clé d'authentification SNMP v3 illisible : ressaisissez-la sur l'équipement.")
    if (device.snmpV3Level === 'authPriv' && (!device.snmpV3PrivProtocol || !privKey)) throw new UserFacingError("Clé de confidentialité SNMP v3 illisible : ressaisissez-la sur l'équipement.")
    return {
      host: device.host,
      version: '3',
      username: device.snmpV3Username,
      level: device.snmpV3Level,
      authProtocol: device.snmpV3AuthProtocol,
      authKey,
      privProtocol: device.snmpV3PrivProtocol,
      privKey,
    }
  }
  const community = decrypt(device.snmpCommunityEnc)
  if (!community) throw new UserFacingError("Communauté SNMP absente ou illisible : ressaisissez-la sur l'équipement de découverte.")
  return { host: device.host, community, version: device.snmpVersion }
}

/** Adresses à sonder par ping : toutes les adresses utilisables (découverte) ou seulement les enregistrées (état). */
async function pingTargets(subnet: Subnet, type: ScanType): Promise<bigint[]> {
  const rows = await IpAddress.query().where('subnet_id', subnet.id).select('address', 'exclude_ping')
  const excluded = new Set(rows.filter((r) => r.excludePing).map((r) => r.address))
  if (type === 'status') return rows.filter((r) => !r.excludePing).map((r) => r.address)
  const range = rangeOf(subnet)
  const targets: bigint[] = []
  for (let a = range.first; a <= range.last; a++) if (!excluded.has(a)) targets.push(a)
  return targets
}

/** Valide la demande et estime la durée : appelé avant de créer le scan pour échouer immédiatement (422). */
export async function planScan(subnet: Subnet, type: ScanType): Promise<{ total: number; estimatedSeconds: number }> {
  assertScannable(subnet)
  const range = rangeOf(subnet)
  const size = range.last - range.first + 1n
  if (type !== 'status' && size > BigInt(maxHosts())) {
    throw new UserFacingError(`Sous-réseau trop grand pour un scan (maximum ${maxHosts()} hôtes).`)
  }
  if (type === 'ping_snmp') {
    await snmpDevice(subnet)
    const total = (await pingTargets(subnet, 'ping')).length
    return { total, estimatedSeconds: Math.max(2, Math.ceil((total / concurrency()) * 1.2) + 1) + 8 }
  }
  if (type === 'ping' || type === 'status') {
    const total = (await pingTargets(subnet, type)).length
    if (type === 'status' && total === 0) throw new UserFacingError("Aucune adresse enregistrée à tester dans ce sous-réseau.")
    // même plafond que la découverte : un scan d'état sur un très grand sous-réseau enverrait autant de pings
    if (total > maxHosts()) throw new UserFacingError(`Trop d'adresses à tester (${total}, maximum ${maxHosts()}).`)
    return { total, estimatedSeconds: Math.max(2, Math.ceil((total / concurrency()) * 1.2) + 1) }
  }
  if (type === 'nmap') return { total: Number(size), estimatedSeconds: Math.max(8, Math.ceil(Number(size) * 0.06) + 6) }
  await snmpDevice(subnet)
  return { total: 0, estimatedSeconds: 8 }
}

async function collect(scan: Scan, subnet: Subnet, progress: { done: number }): Promise<Map<string, string | null>> {
  assertScannable(subnet)
  const range = rangeOf(subnet)
  const inRange = (ip: string) => {
    const p = parseIp(ip)
    return !!p && p.version === 4 && p.value >= range.first && p.value <= range.last
  }
  const hits = new Map<string, string | null>()

  if (scan.type === 'ping' || scan.type === 'status') {
    const targets = await pingTargets(subnet, scan.type)
    await pool(targets, concurrency(), async (a) => {
      const ip = formatIp(a, 4)
      if (await pingHost(ip)) hits.set(ip, null)
      progress.done++
    })
  } else if (scan.type === 'ping_snmp') {
    // 1. balayage ping depuis le serveur (routé) : le pare-feu / cœur qui porte le VLAN résout alors la MAC de chaque hôte joint ;
    // 2. lecture de la table ARP de cet équipement : MAC de chaque hôte, et hôtes qui ne répondent pas au ping mais sont dans la table.
    const dev = await snmpDevice(subnet)
    const targets = await pingTargets(subnet, 'ping')
    await pool(targets, concurrency(), async (a) => {
      const ip = formatIp(a, 4)
      if (await pingHost(ip)) hits.set(ip, null)
      progress.done++
    })
    scan.phase = 'resolving'
    await scan.save()
    for (const [ip, mac] of await snmpArpTable(dev)) if (inRange(ip)) hits.set(ip, mac)
  } else if (scan.type === 'nmap') {
    for (const [ip, mac] of await nmapSweep(subnet)) if (inRange(ip)) hits.set(ip, mac)
    progress.done = scan.total
  } else {
    const dev = await snmpDevice(subnet)
    const table = await snmpArpTable(dev)
    scan.total = table.size
    for (const [ip, mac] of table) if (inRange(ip)) hits.set(ip, mac)
    progress.done = table.size
  }
  if (scan.type === 'ping' || scan.type === 'nmap' || scan.type === 'ping_snmp') {
    const missing = [...hits].filter(([, mac]) => !mac)
    if (missing.length) {
      const arp = await readArpTable()
      for (const [ip] of missing) {
        const mac = arp.get(ip)
        if (mac) hits.set(ip, mac)
      }
    }
  }
  return hits
}

export async function runScan(scanId: number): Promise<void> {
  const scan = await Scan.findOrFail(scanId)
  const progress = { done: 0 }
  let flusher: ReturnType<typeof setInterval> | undefined
  try {
    scan.status = 'running'
    scan.phase = 'scanning'
    scan.startedAt = DateTime.now()
    await scan.save()
    // Écriture périodique de la progression (sans écraser les autres champs du scan)
    flusher = setInterval(() => {
      Scan.query().where('id', scanId).update({ processed: progress.done }).catch(() => {})
    }, 700)

    const subnet = await Subnet.findOrFail(scan.subnetId)
    const hits = await collect(scan, subnet, progress)
    clearInterval(flusher)

    scan.processed = progress.done
    scan.phase = subnet.resolveDns ? 'resolving' : 'finalizing'
    await scan.save()

    const existing = await IpAddress.query().where('subnet_id', subnet.id)
    const known = new Map(existing.map((a) => [formatIp(a.address, 4), a]))
    const results: ScanHit[] = []

    if (scan.type === 'status') {
      for (const a of existing.filter((x) => !x.excludePing)) {
        const ip = formatIp(a.address, 4)
        results.push({ ip, hostname: a.hostname, known: true, alive: hits.has(ip) })
      }
    } else {
      await pool([...hits], 16, async ([ip, mac]) => {
        const hostname = subnet.resolveDns ? await reverseName(ip) : null
        results.push({ ip, mac, hostname, known: known.has(ip) })
      })
    }
    results.sort((a, b) => Number(parseIp(a.ip)!.value - parseIp(b.ip)!.value))

    scan.phase = 'finalizing'
    const knownAlive = [...hits.keys()].filter((ip) => known.has(ip)).map((ip) => known.get(ip)!.id)
    if (knownAlive.length) await IpAddress.query().whereIn('id', knownAlive).update({ last_seen: DateTime.now().toSQL({ includeOffset: false }) })

    scan.alive = hits.size
    scan.results = results

    // Ajout automatique (option choisie au lancement) : avec les droits de l'utilisateur qui a lancé le scan
    if (scan.autoApply && scan.type !== 'status' && scan.userId) {
      try {
        const user = await User.find(scan.userId)
        if (user) {
          const r = await importHits(scan, subnet, results, {
            access: await loadAccess(user),
            fill: scan.autoFill,
            audit: async (action, id, changes) => {
              await AuditLog.create({ userId: scan.userId, action, entityType: 'ip_address', entityId: id, subnetId: subnet.id, changes, ip: null })
            },
          })
          scan.importedCount = r.created
          scan.completedCount = r.completed
          scan.results = results.map((h) => (r.handled.has(h.ip) ? { ...h, known: true } : h))
        }
      } catch (e) {
        logger.error({ err: e, scanId }, 'scan auto-apply failed')
        scan.error = "Le scan est terminé mais l'ajout automatique a échoué : importez les hôtes manuellement."
      }
    }
    scan.status = 'completed'
  } catch (e) {
    scan.status = 'failed'
    scan.error = e instanceof UserFacingError ? e.message : 'Le scan a échoué (voir les journaux du serveur).'
    if (!(e instanceof UserFacingError)) logger.error({ err: e, scanId }, 'scan failed')
  } finally {
    if (flusher) clearInterval(flusher)
  }
  scan.phase = null
  scan.finishedAt = DateTime.now()
  await scan.save()
}
