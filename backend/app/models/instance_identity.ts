import { DateTime } from 'luxon'
import { BaseModel, column } from '@adonisjs/lucid/orm'

/** Identité de l'installation (ligne unique, id = 1) : identifiant aléatoire généré au premier démarrage, auquel une licence peut être liée (voir #services/instance). */
export default class InstanceIdentity extends BaseModel {
  static selfAssignPrimaryKey = true

  @column({ isPrimary: true }) declare id: number
  @column() declare uuid: string
  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
}
