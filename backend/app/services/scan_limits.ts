import { DateTime } from 'luxon'
import { Exception } from '@adonisjs/core/exceptions'
import env from '#start/env'
import Scan from '#models/scan'
import type { ScanType } from '#services/scan_service'

/**
 * Méthodes « avancées » (nmap, SNMP, ping + ARP SNMP) : elles sondent plus que de simples ICMP ou interrogent des équipements
 * réseau. Elles exigent le droit dédié « scan_advanced ». Seuls le scan d'état et le ping ICMP relèvent du droit « scan ».
 */
export const ADVANCED_SCAN_TYPES: readonly ScanType[] = ['nmap', 'snmp', 'ping_snmp']
export const isAdvancedScan = (type: ScanType) => ADVANCED_SCAN_TYPES.includes(type)

const tooMany = (message: string): never => {
  throw new Exception(message, { status: 429, code: 'E_TOO_MANY_SCANS' })
}

/** Un scan « pending/running » plus ancien que cela est considéré comme abandonné (serveur redémarré en cours de scan). */
const STALE_MINUTES = 30

export const scanLimits = () => ({
  /** Scans simultanés sur tout le serveur, tous utilisateurs confondus. */
  maxConcurrent: env.get('SCAN_MAX_CONCURRENT', 3),
  /** Scans simultanés d'un même utilisateur. */
  userMaxActive: env.get('SCAN_USER_MAX_ACTIVE', 1),
  /** Scans lancés par heure et par utilisateur (hors super-utilisateurs). */
  userPerHour: env.get('SCAN_USER_PER_HOUR', 30),
  /** Délai minimal, en secondes, entre deux scans d'un même sous-réseau (hors super-utilisateurs). */
  subnetCooldownSeconds: env.get('SCAN_SUBNET_COOLDOWN', 30),
})

// Une seule instance du backend : un verrou en mémoire rend « vérifier puis créer » atomique entre deux requêtes simultanées.
let chain: Promise<unknown> = Promise.resolve()
export function withScanStartLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn)
  chain = run.catch(() => {})
  return run
}

/** Refuse (429) un lancement qui dépasserait les plafonds anti-flood. À appeler sous `withScanStartLock`, juste avant de créer le scan. */
export async function assertScanAllowed(opts: { userId: number; isSuperuser: boolean; subnetId: number }): Promise<void> {
  const limits = scanLimits()
  const fresh = DateTime.now().minus({ minutes: STALE_MINUTES }).toSQL({ includeOffset: false })!
  const active = () => Scan.query().whereIn('status', ['pending', 'running']).where('created_at', '>', fresh)

  const total = Number((await active().count('* as n').first())?.$extras.n ?? 0)
  if (total >= limits.maxConcurrent) tooMany(`Trop de scans sont déjà en cours sur le serveur (maximum ${limits.maxConcurrent}). Réessayez dans quelques instants.`)

  const mine = Number((await active().where('user_id', opts.userId).count('* as n').first())?.$extras.n ?? 0)
  if (mine >= limits.userMaxActive) tooMany('Vous avez déjà un scan en cours : attendez qu\'il se termine avant d\'en lancer un autre.')

  if (opts.isSuperuser) return

  const hourAgo = DateTime.now().minus({ hours: 1 }).toSQL({ includeOffset: false })!
  const hourly = Number((await Scan.query().where('user_id', opts.userId).where('created_at', '>', hourAgo).count('* as n').first())?.$extras.n ?? 0)
  if (hourly >= limits.userPerHour) tooMany(`Limite atteinte : ${limits.userPerHour} scans par heure et par utilisateur.`)

  const last = await Scan.query().where('subnet_id', opts.subnetId).orderBy('created_at', 'desc').first()
  if (last) {
    const wait = Math.ceil(limits.subnetCooldownSeconds - DateTime.now().diff(last.createdAt, 'seconds').seconds)
    if (wait > 0) tooMany(`Ce sous-réseau vient d'être scanné : réessayez dans ${wait} s.`)
  }
}
