import encryption from '@adonisjs/core/services/encryption'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import AuditLog from '#models/audit_log'
import DeviceConfigSource from '#models/device_config_source'
import NetworkChange from '#models/network_change'
import { DRIVER_BY_ID } from '#services/config_audit/drivers/index'
import type { ParseResult } from '#services/config_audit/drivers/types'
import { detect, type DetectedEvent } from '#services/config_audit/diff'
import { draftFor } from '#services/config_audit/changes_builder'
import { modelSize, readModel, type ConfigModel } from '#services/config_audit/model'
import { CollectError, resolveTarget } from '#services/config_audit/target'
import { probeSshHostKey, runSsh } from '#services/config_audit/transport_ssh'
import { probeTlsFingerprint, restGet } from '#services/config_audit/transport_rest'

/**
 * Collecte d'une source de configuration : lire la configuration de l'équipement, la traduire en modèle normalisé, la comparer à
 * la référence précédente et créer UN changement « détecté automatiquement » par événement du périmètre (VLAN L3 ajouté ou
 * modifié, trunk 802.1Q modifié, règle de pare-feu ajoutée). La première lecture ne crée rien : elle fixe la référence.
 */
export interface Transports {
  resolve: typeof resolveTarget
  probeSsh: typeof probeSshHostKey
  runSsh: typeof runSsh
  probeTls: typeof probeTlsFingerprint
  restGet: typeof restGet
}
const real: Transports = { resolve: resolveTarget, probeSsh: probeSshHostKey, runSsh, probeTls: probeTlsFingerprint, restGet }
let transports: Transports = real
/** Pour les tests : remplace tout ou partie des transports réseau (jamais appelé par l'application). */
export const setConfigTransports = (t: Partial<Transports> | null): void => {
  transports = t ? { ...real, ...t } : real
}

/** Au-delà, on suspecte une lecture partielle puis complète (et non des dizaines de vrais changements) : rien n'est créé. */
export const MAX_CHANGES_PER_RUN = 25
export const MIN_INTERVAL = 5
export const MAX_INTERVAL = 1440

export interface Counts {
  l3Vlans: number
  trunks: number
  rules: number
}
const counts = (m: ConfigModel): Counts => ({ l3Vlans: Object.keys(m.l3Vlans).length, trunks: Object.keys(m.trunks).length, rules: Object.keys(m.rules).length })

const secretOf = (s: DeviceConfigSource) => encryption.decrypt<string>(s.secretEnc) ?? ''

/** Empreinte actuelle du serveur (SSH) ou du certificat (TLS), lue SANS s'authentifier. */
export async function probeSource(s: Pick<DeviceConfigSource, 'driver' | 'host' | 'port' | 'legacySsh'>): Promise<string> {
  const driver = DRIVER_BY_ID.get(s.driver)
  if (!driver) throw new CollectError('unexpected', 'Pilote inconnu.')
  const address = await transports.resolve(s.host)
  return driver.transport === 'ssh' ? transports.probeSsh({ address, port: s.port, legacy: s.legacySsh }) : transports.probeTls(address, s.port, s.host)
}

/** Lit la configuration de la source et la traduit en modèle normalisé. Lève CollectError (message générique). */
export async function collectModel(s: DeviceConfigSource): Promise<ParseResult> {
  const driver = DRIVER_BY_ID.get(s.driver)
  if (!driver) throw new CollectError('unexpected', 'Pilote inconnu.')
  const address = await transports.resolve(s.host)
  const secret = secretOf(s)

  if (driver.transport === 'ssh') {
    const out = await transports.runSsh(
      { address, port: s.port, username: s.username ?? '', password: s.authType === 'password' ? secret : undefined, privateKey: s.authType === 'key' ? secret : undefined, pinned: s.hostFingerprint, legacy: s.legacySsh },
      driver.prelude,
      driver.command
    )
    return driver.parse(out)
  }

  const responses: Record<string, unknown> = {}
  for (const ep of driver.endpoints(s.vdom)) {
    const r = await transports.restGet({ address, host: s.host, port: s.port, token: secret, pinned: s.hostFingerprint }, ep.path)
    if (r.status === 401 || r.status === 403) throw new CollectError('auth', 'Jeton refusé (droits insuffisants ou jeton invalide).')
    if (r.status !== 200) throw new CollectError('http', `L'API a répondu avec le code ${r.status}.`)
    responses[ep.key] = r.body
  }
  return driver.parse(responses)
}

export interface Preview {
  complete: boolean
  problem?: string
  counts: Counts
  /** Éléments reconnus, pour que l'administrateur vérifie l'analyse (sans les blocs de configuration). */
  l3Vlans: { vlan: number; interface: string; addresses: string[]; shutdown: boolean }[]
  trunks: { port: string; tagged: string; native: number | null }[]
  rules: { id: string; name: string | null; summary: string }[]
  /** Ce qu'une lecture créerait maintenant par rapport à la référence enregistrée (aucun changement n'est créé ici). */
  pending: { kind: string; title: string }[]
  hasBaseline: boolean
}

/** « Aperçu de l'analyse » : lit et analyse sans rien enregistrer ni créer. Sert à vérifier un pilote sur un vrai équipement. */
export async function previewSource(s: DeviceConfigSource): Promise<Preview> {
  const r = await collectModel(s)
  const prev = readModel(s.lastModel)
  const name = s.device?.name ?? `Équipement #${s.deviceId}`
  const events = r.complete && prev ? detect(prev, r.model) : []
  return {
    complete: r.complete,
    problem: r.problem,
    counts: counts(r.model),
    l3Vlans: Object.values(r.model.l3Vlans).map(({ vlan, interface: i, addresses, shutdown }) => ({ vlan, interface: i, addresses, shutdown })),
    trunks: Object.values(r.model.trunks).map(({ port, tagged, native }) => ({ port, tagged, native })),
    rules: Object.values(r.model.rules).map(({ id, name: n, summary }) => ({ id, name: n, summary })),
    pending: events.map((e) => ({ kind: e.kind, title: draftFor(e, name).title })),
    hasBaseline: !!prev,
  }
}

export interface RunSummary {
  ok: boolean
  baseline: boolean
  changes: number
  error?: string
  counts?: Counts
}

const nextRun = (s: DeviceConfigSource, failed: boolean) => DateTime.now().plus({ minutes: failed ? Math.min(s.intervalMinutes, 15) : s.intervalMinutes })

/** Crée un changement détecté automatiquement (dans la transaction de mise à jour de la référence). */
async function createChange(trx: ReturnType<typeof db.transaction> extends Promise<infer T> ? T : never, s: DeviceConfigSource, event: DetectedEvent, deviceName: string, siteId: number | null, since: DateTime | null) {
  const d = draftFor(event, deviceName)
  const now = DateTime.now().toUTC()
  const change = await NetworkChange.create(
    {
      title: d.title, type: d.type, reason: 'planned', status: 'done', source: 'auto', needsReview: true, authorId: null, siteId,
      performedAt: now,
      description: `Détecté automatiquement par la lecture de la configuration de ${deviceName}${since ? ` (entre le ${since.toFormat('dd/MM/yyyy HH:mm')} et le ${now.toFormat('dd/MM/yyyy HH:mm')} UTC)` : ''}.\n${d.description}`,
      configBefore: d.configBefore, configAfter: d.configAfter, rollbackPlan: d.rollbackPlan,
    },
    { client: trx }
  )
  await change.related('devices').attach([s.deviceId], trx)
  await AuditLog.create(
    { userId: null, action: 'create', entityType: 'network_change', entityId: change.id, changes: { label: `CHG-${String(change.id).padStart(4, '0')} ${d.title}`, source: 'auto', device_id: s.deviceId }, ip: null },
    { client: trx }
  )
}

/** Message affichable d'une erreur (jamais de détail technique ni d'identifiant). */
export function messageOf(e: unknown): string {
  if (e instanceof CollectError) return e.message
  return 'Collecte impossible.'
}

/**
 * Exécute la collecte d'une source : met à jour la référence et crée les changements détectés. `rebase` = prendre l'état actuel pour
 * référence SANS créer de changement (après un remplacement d'équipement, ou après un « trop de changements »).
 */
export async function runSource(id: number, options: { rebase?: boolean } = {}): Promise<RunSummary> {
  const s = await DeviceConfigSource.query().where('id', id).preload('device').firstOrFail()
  const started = DateTime.now()
  try {
    const r = await collectModel(s)
    if (!r.complete) throw new CollectError('incomplete', r.problem ?? 'Configuration incomplète.')
    const prev = options.rebase ? null : readModel(s.lastModel)
    if (prev && modelSize(prev) > 0 && modelSize(r.model) === 0) {
      throw new CollectError('incomplete', 'La lecture ne contient plus aucun VLAN L3, trunk ni règle : ignorée par prudence (utilisez « Réinitialiser la référence » si c’est voulu).')
    }
    const events = prev ? detect(prev, r.model) : []
    if (events.length > MAX_CHANGES_PER_RUN) {
      throw new CollectError('incomplete', `${events.length} changements détectés d'un coup : lecture ignorée par prudence (utilisez « Réinitialiser la référence » si c’est voulu).`)
    }
    const name = s.device?.name ?? `Équipement #${s.deviceId}`
    await db.transaction(async (trx) => {
      for (const e of events) await createChange(trx, s, e, name, s.device?.siteId ?? null, s.lastRunAt)
      s.useTransaction(trx)
      s.merge({ lastModel: r.model, lastRunAt: started, lastStatus: 'ok', lastError: null, lastChangesCount: events.length, nextRunAt: nextRun(s, false), runningSince: null })
      await s.save()
    })
    return { ok: true, baseline: !prev, changes: events.length, counts: counts(r.model) }
  } catch (e) {
    if (!(e instanceof CollectError)) logger.error({ err: e, sourceId: id }, 'collecte de configuration : erreur inattendue')
    else if (e.detail) logger.warn({ sourceId: id, code: e.code, detail: e.detail }, 'collecte de configuration : échec')
    const error = messageOf(e)
    await DeviceConfigSource.query().where('id', id).update({ last_status: 'error', last_error: error.slice(0, 300), last_run_at: started.toSQL({ includeOffset: false }), next_run_at: nextRun(s, true).toSQL({ includeOffset: false }), running_since: null })
    return { ok: false, baseline: false, changes: 0, error }
  }
}
