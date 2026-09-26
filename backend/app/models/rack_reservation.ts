import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Rack from '#models/rack'
import User from '#models/user'

export default class RackReservation extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare rackId: number
  @column({
    prepare: (v: number[]) => JSON.stringify(v),
    consume: (v: string | number[]) => (typeof v === 'string' ? (JSON.parse(v) as number[]) : v),
  })
  declare units: number[]
  @column() declare userId: number | null
  @column() declare description: string
  @belongsTo(() => Rack) declare rack: BelongsTo<typeof Rack>
  @belongsTo(() => User) declare user: BelongsTo<typeof User>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
