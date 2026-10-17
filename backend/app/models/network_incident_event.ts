import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import User from '#models/user'

/** Événement de la chronologie d'un incident (constat, communication, décision). */
export default class NetworkIncidentEvent extends BaseModel {
  static table = 'network_incident_events'

  @column({ isPrimary: true }) declare id: number
  @column() declare incidentId: number
  @column.dateTime() declare occurredAt: DateTime
  @column() declare text: string
  @column() declare authorId: number | null
  @belongsTo(() => User, { foreignKey: 'authorId' }) declare author: BelongsTo<typeof User>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
}
