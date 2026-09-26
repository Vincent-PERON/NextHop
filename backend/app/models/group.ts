import { DateTime } from 'luxon'
import { BaseModel, column, manyToMany } from '@adonisjs/lucid/orm'
import type { ManyToMany } from '@adonisjs/lucid/types/relations'
import User from '#models/user'
import ObjectPermission from '#models/object_permission'

export default class Group extends BaseModel {
  @column({ isPrimary: true }) declare id: number
  @column() declare name: string
  @column() declare description: string | null

  @manyToMany(() => User, { pivotTable: 'user_groups', pivotForeignKey: 'group_id', pivotRelatedForeignKey: 'user_id' })
  declare users: ManyToMany<typeof User>

  @manyToMany(() => ObjectPermission, { pivotTable: 'group_permissions', pivotForeignKey: 'group_id', pivotRelatedForeignKey: 'permission_id' })
  declare permissions: ManyToMany<typeof ObjectPermission>

  @column.dateTime({ autoCreate: true }) declare createdAt: DateTime
  @column.dateTime({ autoCreate: true, autoUpdate: true }) declare updatedAt: DateTime | null
}
