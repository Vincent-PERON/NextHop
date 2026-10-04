import cron from 'node-cron'
import logger from '@adonisjs/core/services/logger'
import { generateDueRounds } from '#services/rack_inspection'

let running = false

/** Génère quotidiennement les rondes arrivées à échéance. Verrou en mémoire : évite un chevauchement si une exécution dépasse l'intervalle. */
export function startRackInspectionScheduler() {
  cron.schedule('0 3 * * *', async () => {
    if (running) return
    running = true
    try {
      const { created } = await generateDueRounds()
      if (created) logger.info(`rondes de baies générées : ${created}`)
    } catch (e) {
      logger.error({ err: e }, 'rack inspection scheduler failed')
    } finally {
      running = false
    }
  })
}
