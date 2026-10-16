import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { jsonColumn } from '#models/json_column'

/** Destinataires du compte-rendu PDF de ronde (ligne unique, id = 1). */
export default class RackInspectionReportSetting extends BaseModel {
  public static table = 'rack_inspection_report_settings'
  static selfAssignPrimaryKey = true

  @column({ isPrimary: true }) declare id: number
  @column({ ...jsonColumn }) declare recipients: string[] | null
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
