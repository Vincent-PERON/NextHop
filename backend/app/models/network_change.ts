import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, computed, manyToMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, ManyToMany } from '@adonisjs/lucid/types/relations'
import Device from '#models/device'
import Site from '#models/site'
import User from '#models/user'
import NetworkIncident from '#models/network_incident'
import { changeReference, type ChangeReason, type ChangeStatus, type ChangeType } from '#services/network_changes'

/** Changement réseau déclaré dans le registre (module Exploitation). */
export default class NetworkChange extends BaseModel {
  static table = 'network_changes'

  @column({ isPrimary: true }) declare id: number
  @column() declare title: string
  @column() declare type: ChangeType
  @column() declare reason: ChangeReason
  @column() declare status: ChangeStatus
  @column() declare incidentId: number | null
  @column() declare siteId: number | null
  @column() declare authorId: number | null
  @column.dateTime() declare plannedFor: DateTime | null
  @column.dateTime() declare performedAt: DateTime | null
  @column.dateTime() declare rolledBackAt: DateTime | null
  @column() declare description: string | null
  @column() declare commands: string | null
  @column() declare configBefore: string | null
  @column() declare configAfter: string | null
  @column() declare expectedImpact: string | null
  @column() declare rollbackPlan: string
  @column() declare statusNote: string | null
  @column() declare externalRef: string | null
  @column() declare otherTargets: string | null
  /** « manual » (déclaré) ou « auto » (détecté dans la configuration d'un équipement). */
  @column() declare source: 'manual' | 'auto'
  /** Détecté automatiquement et pas encore relu par un utilisateur. */
  @column({ consume: (v) => Boolean(v) }) declare needsReview: boolean
  @belongsTo(() => NetworkIncident, { foreignKey: 'incidentId' }) declare incident: BelongsTo<typeof NetworkIncident>
  @belongsTo(() => Site) declare site: BelongsTo<typeof Site>
  @belongsTo(() => User, { foreignKey: 'authorId' }) declare author: BelongsTo<typeof User>
  @manyToMany(() => Device, { pivotTable: 'network_change_devices', pivotForeignKey: 'change_id', pivotRelatedForeignKey: 'device_id' })
  declare devices: ManyToMany<typeof Device>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null

  @computed() get reference() {
    return changeReference(this.id)
  }
}
