import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Site from '#models/site'

export default class SdaNumber extends BaseModel {
  static table = 'sda_numbers'

  @column({ isPrimary: true }) declare id: number
  @column() declare siteId: number
  @column() declare number: string
  @column() declare rangeEnd: string | null
  @column() declare label: string | null
  @column() declare description: string | null
  @belongsTo(() => Site) declare site: BelongsTo<typeof Site>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
