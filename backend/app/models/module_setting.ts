import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** Interrupteurs de modules optionnels (ligne unique, id = 1). Désactivé par défaut = masqué partout, y compris l'API. */
export default class ModuleSetting extends BaseModel {
  static selfAssignPrimaryKey = true

  @column({ isPrimary: true }) declare id: number
  @column({ consume: (v) => Boolean(v) }) declare pabxCircuitEnabled: boolean
  @column({ consume: (v) => Boolean(v) }) declare fiberCircuitEnabled: boolean
  @column({ consume: (v) => Boolean(v) }) declare phpipamImportEnabled: boolean
  @column({ consume: (v) => Boolean(v) }) declare rackInspectionEnabled: boolean
  @column({ consume: (v) => Boolean(v) }) declare exploitationEnabled: boolean
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
