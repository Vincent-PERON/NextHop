import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Site from '#models/site'
import RackRole from '#models/rack_role'
import Device from '#models/device'
import RackReservation from '#models/rack_reservation'

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

export default class Rack extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare name: string
  @column() declare siteId: number
  @column() declare facilityId: string | null
  @column() declare location: string | null
  @column() declare status: 'active' | 'planned' | 'reserved' | 'available' | 'deprecated'
  @column() declare roleId: number | null
  @column() declare serial: string | null
  @column() declare assetTag: string | null
  @column() declare formFactor: string | null
  @column() declare width: 10 | 19 | 21 | 23
  @column() declare uHeight: number
  @column() declare startingUnit: number
  @column({ consume: (v) => Boolean(v) }) declare descUnits: boolean
  @column() declare outerWidth: number | null
  @column() declare outerDepth: number | null
  @column() declare outerUnit: 'mm' | 'in' | null
  @column({ consume: num }) declare weight: number | null
  @column({ consume: num }) declare maxWeight: number | null
  @column() declare weightUnit: 'kg' | 'g' | 'lb' | 'oz' | null
  @column() declare mountingDepth: number | null
  @column() declare comments: string | null
  @belongsTo(() => Site) declare site: BelongsTo<typeof Site>
  @belongsTo(() => RackRole, { foreignKey: 'roleId' }) declare role: BelongsTo<typeof RackRole>
  @hasMany(() => Device) declare devices: HasMany<typeof Device>
  @hasMany(() => RackReservation) declare reservations: HasMany<typeof RackReservation>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null

  /** Numéros d'unités de bas en haut, dans l'ordre d'affichage (élévation). */
  get units(): number[] {
    const list = Array.from({ length: this.uHeight }, (_, i) => this.startingUnit + i)
    return this.descUnits ? list.reverse() : list
  }
}
