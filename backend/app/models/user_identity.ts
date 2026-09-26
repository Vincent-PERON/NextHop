import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { ProviderType } from '#models/auth_provider'

export default class UserIdentity extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare userId: number
  @column() declare providerType: ProviderType
  @column() declare subject: string
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
}
