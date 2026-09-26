import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Manufacturer from '#models/manufacturer'

export default class DeviceType extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare manufacturerId: number
  @column() declare model: string
  @column() declare slug: string
  @column({ consume: (v) => Number(v) }) declare uHeight: number
  @column({ consume: (v) => Boolean(v) }) declare isFullDepth: boolean
  @column() declare partNumber: string | null
  @column() declare airflow: string | null
  @column() declare description: string | null
  @belongsTo(() => Manufacturer) declare manufacturer: BelongsTo<typeof Manufacturer>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
