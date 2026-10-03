import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** Licence active (ligne unique, id = 1). `raw` est le blob .lic brut, jamais la source de vérité pour les infos qu'il contient : tout est revérifié depuis lui à chaque lecture (voir #services/license). */
export default class License extends BaseModel {
  static selfAssignPrimaryKey = true

  @column({ isPrimary: true }) declare id: number
  @column({ serializeAs: null }) declare raw: string
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
