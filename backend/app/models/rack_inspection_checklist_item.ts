import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** Item global de checklist de ronde des baies. Référencé par id dans `rack_inspection_rack_entries.checklist_values`. */
export default class RackInspectionChecklistItem extends BaseModel {
  public static table = 'rack_inspection_checklist_items'

  @column({ isPrimary: true }) declare id: number
  @column() declare label: string
  @column() declare description: string | null
  @column({ consume: (v) => Boolean(v) }) declare required: boolean
  @column() declare position: number
  @column({ consume: (v) => Boolean(v) }) declare active: boolean
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
