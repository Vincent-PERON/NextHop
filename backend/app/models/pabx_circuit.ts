import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import PabxCircuitHop from '#models/pabx_circuit_hop'

export default class PabxCircuit extends BaseModel {
  static table = 'pabx_circuits'

  @column({ isPrimary: true }) declare id: number
  @column() declare name: string
  @column() declare pabxPort: string
  @column() declare endpointLabel: string | null
  @column() declare description: string | null
  @hasMany(() => PabxCircuitHop, { foreignKey: 'circuitId' }) declare hops: HasMany<typeof PabxCircuitHop>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
