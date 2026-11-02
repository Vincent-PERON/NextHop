import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import SiteGroup from '#models/site_group'
import Subnet from '#models/subnet'
import Rack from '#models/rack'

export default class Site extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare name: string
  @column() declare slug: string
  @column() declare initials: string | null
  @column() declare status: 'active' | 'planned' | 'staging' | 'decommissioning' | 'retired'
  @column() declare siteGroupId: number | null
  @column() declare facility: string | null
  @column() declare physicalAddress: string | null
  @column({ consume: (v) => (v === null ? null : Number(v)) }) declare latitude: number | null
  @column({ consume: (v) => (v === null ? null : Number(v)) }) declare longitude: number | null
  @column() declare contactName: string | null
  @column() declare contactEmail: string | null
  @column() declare description: string | null
  @column() declare comments: string | null
  @belongsTo(() => SiteGroup) declare siteGroup: BelongsTo<typeof SiteGroup>
  @hasMany(() => Subnet) declare subnets: HasMany<typeof Subnet>
  @hasMany(() => Rack) declare racks: HasMany<typeof Rack>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
