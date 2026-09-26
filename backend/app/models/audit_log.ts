import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'

export default class AuditLog extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare userId: number | null
  @column() declare action: string
  @column() declare entityType: string
  @column() declare entityId: number | null
  @column() declare subnetId: number | null
  @column({
    prepare: (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v)),
    consume: (v: string | null) => (v ? JSON.parse(v) : null),
  })
  declare changes: unknown
  @column() declare ip: string | null
  @belongsTo(() => User) declare user: BelongsTo<typeof User>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
}
