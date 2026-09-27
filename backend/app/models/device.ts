import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, computed } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import DeviceType from '#models/device_type'
import DeviceRole from '#models/device_role'
import Site from '#models/site'
import Rack from '#models/rack'

export default class Device extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare name: string | null
  @column() declare deviceTypeId: number
  @column() declare roleId: number
  @column() declare siteId: number
  @column() declare rackId: number | null
  @column({ consume: (v) => (v === null ? null : Number(v)) }) declare position: number | null
  @column() declare face: 'front' | 'rear' | null
  @column({ consume: (v) => (v === null ? null : Number(v)) }) declare uHeightOverride: number | null
  @column() declare status: string
  @column() declare serial: string | null
  @column() declare assetTag: string | null
  @column() declare managementIp: string | null
  @column() declare snmpVersion: '1' | '2c' | null
  @column({ serializeAs: null }) declare snmpCommunityEnc: string | null
  @column() declare description: string | null
  @column() declare comments: string | null
  @belongsTo(() => DeviceType) declare deviceType: BelongsTo<typeof DeviceType>
  @belongsTo(() => DeviceRole, { foreignKey: 'roleId' }) declare role: BelongsTo<typeof DeviceRole>
  @belongsTo(() => Site) declare site: BelongsTo<typeof Site>
  @belongsTo(() => Rack) declare rack: BelongsTo<typeof Rack>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null

  @computed() get hasSnmpCommunity() {
    return !!this.snmpCommunityEnc
  }
}
