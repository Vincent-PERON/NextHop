import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column, computed } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import DeviceRole from '#models/device_role'
import EquipmentKind from '#models/equipment_kind'
import Manufacturer from '#models/manufacturer'
import Site from '#models/site'
import Rack from '#models/rack'

export default class Device extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare name: string | null
  @column() declare manufacturerId: number | null
  @column() declare roleId: number
  @column() declare kindId: number | null
  @column() declare siteId: number
  @column() declare rackId: number | null
  @column({ consume: (v) => (v === null ? null : Number(v)) }) declare position: number | null
  @column() declare face: 'front' | 'rear' | null
  @column({ consume: (v) => Number(v) }) declare uHeight: number
  @column({ consume: (v) => Boolean(v) }) declare isFullDepth: boolean
  @column() declare status: string
  @column() declare serial: string | null
  @column() declare assetTag: string | null
  @column() declare managementIp: string | null
  @column() declare snmpVersion: '1' | '2c' | null
  @column({ serializeAs: null }) declare snmpCommunityEnc: string | null
  @column() declare description: string | null
  @column() declare comments: string | null
  @belongsTo(() => Manufacturer) declare manufacturer: BelongsTo<typeof Manufacturer>
  @belongsTo(() => DeviceRole, { foreignKey: 'roleId' }) declare role: BelongsTo<typeof DeviceRole>
  @belongsTo(() => EquipmentKind, { foreignKey: 'kindId' }) declare kind: BelongsTo<typeof EquipmentKind>
  @belongsTo(() => Site) declare site: BelongsTo<typeof Site>
  @belongsTo(() => Rack) declare rack: BelongsTo<typeof Rack>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null

  @computed() get hasSnmpCommunity() {
    return !!this.snmpCommunityEnc
  }
}
