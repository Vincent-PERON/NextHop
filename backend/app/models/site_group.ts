import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Site from '#models/site'

export default class SiteGroup extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare name: string
  @column() declare slug: string
  @column() declare description: string | null
  @column() declare parentId: number | null
  @belongsTo(() => SiteGroup, { foreignKey: 'parentId' }) declare parent: BelongsTo<typeof SiteGroup>
  @hasMany(() => Site) declare sites: HasMany<typeof Site>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
