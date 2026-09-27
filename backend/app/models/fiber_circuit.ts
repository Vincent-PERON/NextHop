import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import FiberCircuitHop from '#models/fiber_circuit_hop'

export default class FiberCircuit extends BaseModel {
  static table = 'fiber_circuits'

  @column({ isPrimary: true }) declare id: number
  @column() declare name: string
  @column() declare sourcePort: string
  @column() declare endpointLabel: string | null
  @column() declare description: string | null
  @hasMany(() => FiberCircuitHop, { foreignKey: 'circuitId' }) declare hops: HasMany<typeof FiberCircuitHop>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
