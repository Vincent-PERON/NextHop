import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Device from '#models/device'

/** Source de configuration d'un équipement (voir la migration pour le rôle de chaque colonne). */
export default class DeviceConfigSource extends BaseModel {
  static table = 'device_config_sources'

  @column({ isPrimary: true }) declare id: number
  @column() declare deviceId: number
  @column() declare driver: string
  @column() declare host: string
  @column() declare port: number
  @column() declare username: string | null
  @column() declare authType: 'password' | 'key' | 'token'
  /** Chiffré ; jamais sérialisé. */
  @column({ serializeAs: null }) declare secretEnc: string
  @column() declare hostFingerprint: string | null
  @column() declare vdom: string | null
  @column({ consume: (v) => Boolean(v) }) declare legacySsh: boolean
  @column({ consume: (v) => Boolean(v) }) declare enabled: boolean
  @column() declare intervalMinutes: number
  @column.dateTime() declare nextRunAt: DateTime | null
  @column.dateTime() declare runningSince: DateTime | null
  @column.dateTime() declare lastRunAt: DateTime | null
  @column() declare lastStatus: 'never' | 'ok' | 'error'
  @column() declare lastError: string | null
  @column() declare lastChangesCount: number
  @column({
    serializeAs: null,
    prepare: (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v)),
    consume: (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v),
  })
  declare lastModel: unknown
  @belongsTo(() => Device) declare device: BelongsTo<typeof Device>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
