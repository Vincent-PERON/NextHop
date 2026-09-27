import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import PabxCircuit from '#models/pabx_circuit'

export default class PabxCircuitHop extends BaseModel {
  static table = 'pabx_circuit_hops'

  @column({ isPrimary: true }) declare id: number
  @column() declare circuitId: number
  @column() declare position: number
  // Texte libre (ex. « A ») : aucun lien avec l'inventaire des baies physiques, volontairement.
  @column() declare rackLabel: string
  @column() declare port: string
  @belongsTo(() => PabxCircuit, { foreignKey: 'circuitId' }) declare circuit: BelongsTo<typeof PabxCircuit>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
