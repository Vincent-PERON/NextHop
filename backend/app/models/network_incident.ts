import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, computed, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Site from '#models/site'
import User from '#models/user'
import NetworkIncidentEvent from '#models/network_incident_event'
import NetworkIncidentAction from '#models/network_incident_action'
import NetworkChange from '#models/network_change'
import { incidentReference } from '#services/network_changes'

/** Incident réseau : regroupe des changements, porte une chronologie et des actions correctives. */
export default class NetworkIncident extends BaseModel {
  static table = 'network_incidents'

  @column({ isPrimary: true }) declare id: number
  @column() declare title: string
  @column() declare status: 'open' | 'resolved'
  @column.dateTime() declare startedAt: DateTime
  @column.dateTime() declare resolvedAt: DateTime | null
  @column() declare summary: string | null
  @column() declare impact: string | null
  @column() declare rootCause: string | null
  @column() declare externalRef: string | null
  @column() declare siteId: number | null
  @column() declare authorId: number | null
  @belongsTo(() => Site) declare site: BelongsTo<typeof Site>
  @belongsTo(() => User, { foreignKey: 'authorId' }) declare author: BelongsTo<typeof User>
  @hasMany(() => NetworkIncidentEvent, { foreignKey: 'incidentId' }) declare events: HasMany<typeof NetworkIncidentEvent>
  @hasMany(() => NetworkIncidentAction, { foreignKey: 'incidentId' }) declare actions: HasMany<typeof NetworkIncidentAction>
  @hasMany(() => NetworkChange, { foreignKey: 'incidentId' }) declare changes: HasMany<typeof NetworkChange>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null

  @computed() get reference() {
    return incidentReference(this.id)
  }
}
