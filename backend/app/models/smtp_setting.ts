import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** Configuration SMTP unique (ligne id = 1). Le mot de passe est chiffré et n'est jamais sérialisé. */
export default class SmtpSetting extends BaseModel {
  static selfAssignPrimaryKey = true

  @column({ isPrimary: true }) declare id: number
  @column({ consume: (v) => Boolean(v) }) declare enabled: boolean
  @column() declare host: string
  @column() declare port: number
  @column() declare security: 'none' | 'starttls' | 'tls'
  @column() declare username: string | null
  @column({ serializeAs: null }) declare passwordEnc: string | null
  @column() declare fromEmail: string
  @column() declare fromName: string | null
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
