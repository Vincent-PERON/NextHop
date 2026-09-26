import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, computed } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Subnet from '#models/subnet'
import Device from '#models/device'
import { formatIp } from '#services/ip'
import { jsonColumn } from '#models/json_column'

export default class IpAddress extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare subnetId: number
  @column({ consume: (v) => BigInt(String(v)), serialize: (v: bigint) => v.toString() }) declare address: bigint
  @column() declare hostname: string | null
  @column() declare description: string | null
  @column() declare mac: string | null
  @column() declare owner: string | null
  @column() declare state: 'active' | 'reserved' | 'offline' | 'dhcp'
  @column() declare note: string | null
  @column() declare deviceId: number | null
  @column({ consume: (v) => Boolean(v) }) declare excludePing: boolean
  @column({ ...jsonColumn }) declare customFields: Record<string, string | number | boolean> | null
  @column.dateTime() declare lastSeen: DateTime | null
  @belongsTo(() => Subnet) declare subnet: BelongsTo<typeof Subnet>
  @belongsTo(() => Device) declare device: BelongsTo<typeof Device>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null

  // `subnet` doit être préchargé pour connaître la version ; sinon IPv4 par défaut n'est PAS supposé
  @computed() get ip() {
    const v = (this.$extras.version as 4 | 6 | undefined) ?? (this.subnet?.version as 4 | 6 | undefined)
    return v ? formatIp(this.address, v) : null
  }
}
