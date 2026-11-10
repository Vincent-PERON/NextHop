import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** Société de l'utilisateur : nom et coordonnées (ligne unique, id = 1). */
export default class CompanySetting extends BaseModel {
  public static table = 'company_settings'
  static selfAssignPrimaryKey = true

  @column({ isPrimary: true }) declare id: number
  @column() declare name: string | null
  @column() declare address: string | null
  @column() declare postalCode: string | null
  @column() declare city: string | null
  @column() declare country: string | null
  @column() declare phone: string | null
  @column() declare email: string | null
  @column() declare website: string | null
  @column() declare registration: string | null
  // Logo : binaire jamais sérialisé (servi par une route dédiée)
  @column({ serializeAs: null }) declare logo: Buffer | null
  @column({ serializeAs: null }) declare logoMime: string | null
  @column({ serializeAs: null }) declare logoWidth: number | null
  @column({ serializeAs: null }) declare logoHeight: number | null
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
