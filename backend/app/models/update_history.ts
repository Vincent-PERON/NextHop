import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** Une version installée (détectée au démarrage) : de quelle version, vers laquelle, et quand. */
export default class UpdateHistory extends BaseModel {
  static table = 'update_history'

  @column({ isPrimary: true }) declare id: number
  @column() declare fromVersion: string | null
  @column() declare toVersion: string
  @column.dateTime() declare appliedAt: DateTime
}
