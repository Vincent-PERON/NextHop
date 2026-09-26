import { DateTime } from 'luxon'
import { BaseModel, column, hasMany } from '@adonisjs/lucid/orm'
import type { HasMany } from '@adonisjs/lucid/types/relations'
import Subnet from '#models/subnet'

export default class Vlan extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  /** Numéro de VLAN (802.1Q, 1-4094) ; `id` est la clé technique référencée par les sous-réseaux. */
  @column() declare vid: number
  @column() declare name: string
  @column() declare description: string | null
  @hasMany(() => Subnet) declare subnets: HasMany<typeof Subnet>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
