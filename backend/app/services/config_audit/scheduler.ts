import cron from 'node-cron'
import logger from '@adonisjs/core/services/logger'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import DeviceConfigSource from '#models/device_config_source'
import { runSource } from '#services/config_audit/collector'
import { isModuleEnabled } from '#services/modules'

const MAX_PER_TICK = 4
/** Une collecte « en cours » depuis plus longtemps est considérée comme abandonnée (arrêt du serveur en cours de lecture). */
const STALE_MINUTES = 20

/**
 * Réserve une source pour cette exécution (une seule instance la traite) : UPDATE conditionnel, atomique en base.
 * Renvoie vrai si la réservation a réussi.
 */
export async function claim(id: number): Promise<boolean> {
  const now = DateTime.now().toSQL({ includeOffset: false })!
  const stale = DateTime.now().minus({ minutes: STALE_MINUTES }).toSQL({ includeOffset: false })!
  const res: unknown = await db.from('device_config_sources').where('id', id).where((q) => q.whereNull('running_since').orWhere('running_since', '<', stale)).update({ running_since: now })
  return Number(Array.isArray(res) ? res[0] : res) > 0
}

/** Lance les collectes arrivées à échéance (module activé ET licencié, source activée). */
export async function runDueSources(): Promise<number> {
  if (!(await isModuleEnabled('exploitation'))) return 0
  const now = DateTime.now().toSQL({ includeOffset: false })!
  const due = await DeviceConfigSource.query().where('enabled', true).where((q) => q.whereNull('next_run_at').orWhere('next_run_at', '<=', now)).orderBy('next_run_at', 'asc').limit(MAX_PER_TICK)
  let done = 0
  for (const s of due) {
    if (!(await claim(s.id))) continue
    await runSource(s.id)
    done++
  }
  return done
}

let busy = false

/** Vérifie chaque minute les sources à collecter. Verrou en mémoire : pas de chevauchement si une collecte dépasse la minute. */
export function startConfigAuditScheduler() {
  cron.schedule('* * * * *', async () => {
    if (busy) return
    busy = true
    try {
      const n = await runDueSources()
      if (n) logger.info(`collecte des configurations : ${n} source(s) traitée(s)`)
    } catch (e) {
      logger.error({ err: e }, 'config audit scheduler failed')
    } finally {
      busy = false
    }
  })
}
