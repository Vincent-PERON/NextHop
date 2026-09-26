import { DateTime } from 'luxon'
import { BaseModel, column, manyToMany } from '@adonisjs/lucid/orm'
import type { ManyToMany } from '@adonisjs/lucid/types/relations'
import User from '#models/user'
import Group from '#models/group'
import { jsonColumn } from '#models/json_column'

/** Autorisation à la NetBox : types d'objets × actions, restreinte optionnellement par des contraintes. */
export default class ObjectPermission extends BaseModel {
  static table = 'object_permissions'

  @column({ isPrimary: true }) declare id: number
  @column() declare name: string
  @column() declare description: string | null
  @column({ consume: (v) => Boolean(v) }) declare enabled: boolean
  @column({ ...jsonColumn }) declare objectTypes: string[]
  @column({ ...jsonColumn }) declare actions: string[]
  /** null | objet | liste d'objets (OU logique) ; voir services/permissions.ts */
  @column({ ...jsonColumn }) declare constraints: unknown

  @manyToMany(() => Group, { pivotTable: 'group_permissions', pivotForeignKey: 'permission_id', pivotRelatedForeignKey: 'group_id' })
  declare groups: ManyToMany<typeof Group>

  @manyToMany(() => User, { pivotTable: 'user_permissions', pivotForeignKey: 'permission_id', pivotRelatedForeignKey: 'user_id' })
  declare users: ManyToMany<typeof User>

  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
