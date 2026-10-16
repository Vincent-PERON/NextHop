import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Site from '#models/site'

/** Planning récurrent de ronde des baies, un par site (périmètre d'une ronde = un site). */
export default class RackInspectionSchedule extends BaseModel {
  public static table = 'rack_inspection_schedules'

  @column({ isPrimary: true }) declare id: number
  @column() declare siteId: number
  @column() declare intervalMonths: number
  @column.date() declare nextDueDate: DateTime
  @column({ consume: (v) => Boolean(v) }) declare active: boolean
  @belongsTo(() => Site) declare site: BelongsTo<typeof Site>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
