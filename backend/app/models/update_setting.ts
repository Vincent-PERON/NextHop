import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** Réglage de la vérification des mises à jour (ligne unique, id = 1). */
export default class UpdateSetting extends BaseModel {
  static selfAssignPrimaryKey = true

  @column({ isPrimary: true }) declare id: number
  @column({ consume: (v) => Boolean(v) }) declare enabled: boolean
  @column() declare manifestUrl: string | null
  @column.dateTime() declare lastCheckedAt: DateTime | null
  @column() declare lastError: string | null
  /** Enveloppe signée du dernier manifeste valide, telle que reçue (signature revérifiée à chaque lecture). */
  @column() declare cachedManifest: string | null
  /** Date d'émission (signée) du dernier manifeste accepté : sert à refuser un manifeste plus ancien (rejeu). */
  @column.dateTime() declare manifestIssuedAt: DateTime | null
  @column() declare installedVersion: string | null
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
