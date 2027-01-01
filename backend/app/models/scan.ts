import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Subnet from '#models/subnet'

export default class Scan extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare subnetId: number
  @column() declare type: 'ping' | 'nmap' | 'snmp' | 'status' | 'ping_snmp'
  @column() declare status: 'pending' | 'running' | 'completed' | 'failed'
  @column() declare total: number
  @column() declare alive: number
  @column() declare processed: number
  @column() declare estimatedSeconds: number
  @column() declare phase: 'scanning' | 'resolving' | 'finalizing' | null
  @column({
    prepare: (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v)),
    consume: (v: string | null) => (v ? JSON.parse(v) : null),
  })
  declare results: unknown
  @column() declare error: string | null
  @column() declare userId: number | null
  @column({ consume: (v) => Boolean(v) }) declare autoApply: boolean
  /** Le demandeur peut aussi modifier les adresses : le scan complète alors leurs MAC / noms d'hôte vides. */
  @column({ consume: (v) => Boolean(v) }) declare autoFill: boolean
  @column() declare importedCount: number
  @column() declare completedCount: number
  @column.dateTime() declare startedAt: DateTime | null
  @column.dateTime() declare finishedAt: DateTime | null
  @belongsTo(() => Subnet) declare subnet: BelongsTo<typeof Subnet>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
