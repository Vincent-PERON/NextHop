import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** Action corrective d'un incident. */
export default class NetworkIncidentAction extends BaseModel {
  static table = 'network_incident_actions'

  @column({ isPrimary: true }) declare id: number
  @column() declare incidentId: number
  @column() declare text: string
  @column() declare status: 'todo' | 'done'
  @column.dateTime() declare doneAt: DateTime | null
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
}
