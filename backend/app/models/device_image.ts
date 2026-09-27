import { DateTime } from 'luxon'
import { BaseModel, belongsTo, column } from '@adonisjs/lucid/orm'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Device from '#models/device'

export default class DeviceImage extends BaseModel {
  public static table = 'device_images'

  @column({ isPrimary: true }) declare id: number
  @column() declare deviceId: number
  @column() declare face: 'front' | 'rear'
  // Jamais sérialisée : ce modèle ne doit servir qu'à écrire/lire le binaire, pas à transiter par le JSON de l'API.
  @column({ serializeAs: null }) declare data: Buffer
  @column() declare mime: string
  @column() declare size: number
  @belongsTo(() => Device) declare device: BelongsTo<typeof Device>
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
