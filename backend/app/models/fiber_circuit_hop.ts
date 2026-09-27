import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import FiberCircuit from '#models/fiber_circuit'

export default class FiberCircuitHop extends BaseModel {
  static table = 'fiber_circuit_hops'

  @column({ isPrimary: true }) declare id: number
  @column() declare circuitId: number
  @column() declare position: number
  // Texte libre (ex. « A ») : aucun lien avec l'inventaire des baies physiques, volontairement.
  @column() declare rackLabel: string
  @column() declare port: string
  @column() declare connector: 'LC' | 'ST' | 'SC'
  @column() declare fiberType: 'OS1' | 'OS2' | 'OM1' | 'OM2' | 'OM3' | 'OM4'
  @belongsTo(() => FiberCircuit, { foreignKey: 'circuitId' }) declare circuit: BelongsTo<typeof FiberCircuit>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
