import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, computed, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import Site from '#models/site'
import Vlan from '#models/vlan'
import IpAddress from '#models/ip_address'
import { formatIp, type IpVersion } from '#services/ip'

const big = (v: unknown) => BigInt(String(v))

export default class Subnet extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare siteId: number
  @column() declare version: IpVersion
  @column({ consume: big, serialize: (v: bigint) => v.toString() }) declare networkStart: bigint
  @column({ consume: big, serialize: (v: bigint) => v.toString() }) declare networkEnd: bigint
  @column() declare mask: number
  @column() declare name: string | null
  @column() declare description: string | null
  @column({ consume: (v) => Boolean(v) }) declare isPool: boolean
  @column({ consume: (v) => Boolean(v) }) declare pingSubnet: boolean
  @column({ consume: (v) => Boolean(v) }) declare discoverSubnet: boolean
  @column({ consume: (v) => Boolean(v) }) declare resolveDns: boolean
  @column() declare scanDeviceId: number | null
  @column() declare gateway: string | null
  @column() declare vlanId: number | null
  @belongsTo(() => Site) declare site: BelongsTo<typeof Site>
  @belongsTo(() => Vlan) declare vlan: BelongsTo<typeof Vlan>
  @hasMany(() => IpAddress) declare ipAddresses: HasMany<typeof IpAddress>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null

  @computed() get cidr() {
    return `${formatIp(this.networkStart, this.version)}/${this.mask}`
  }
}
