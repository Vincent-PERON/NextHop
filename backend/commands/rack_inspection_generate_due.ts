import { BaseCommand } from '@adonisjs/core/ace'

/** Génère les rondes de baies arrivées à échéance (même logique que le planificateur interne). Utile pour les tests manuels. */
export default class RackInspectionGenerateDue extends BaseCommand {
  static commandName = 'rack_inspection:generate_due'
  static description = 'Génère les rondes de baies arrivées à échéance.'

  async run() {
    const { generateDueRounds } = await import('#services/rack_inspection')
    const result = await generateDueRounds()
    this.logger.info(`${result.created} ronde(s) générée(s).`)
  }
}
