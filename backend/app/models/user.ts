import { DateTime } from 'luxon'
import hash from '@adonisjs/core/services/hash'
import { compose } from '@adonisjs/core/helpers'
import { BaseModel, column, computed, manyToMany } from '@adonisjs/lucid/orm'
import type { ManyToMany } from '@adonisjs/lucid/types/relations'
import Group from '#models/group'
import ObjectPermission from '#models/object_permission'
import { withAuthFinder } from '@adonisjs/auth/mixins/lucid'

const AuthFinder = withAuthFinder(() => hash.use('argon2'), {
  uids: ['email'],
  passwordColumnName: 'password',
})

export default class User extends compose(BaseModel, AuthFinder) {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare firstName: string | null

  @column()
  declare lastName: string | null

  @column({ consume: (v) => Boolean(v) })
  declare isActive: boolean

  @column({ consume: (v) => Boolean(v) })
  declare isSuperuser: boolean

  @column()
  declare email: string

  @column({ serializeAs: null })
  declare password: string

  @column({ consume: (v) => Boolean(v) })
  declare mustChangeCredentials: boolean

  @manyToMany(() => Group, { pivotTable: 'user_groups', pivotForeignKey: 'user_id', pivotRelatedForeignKey: 'group_id' })
  declare groups: ManyToMany<typeof Group>

  @manyToMany(() => ObjectPermission, { pivotTable: 'user_permissions', pivotForeignKey: 'user_id', pivotRelatedForeignKey: 'permission_id' })
  declare permissions: ManyToMany<typeof ObjectPermission>

  @computed()
  get fullName() {
    return [this.firstName, this.lastName].filter(Boolean).join(' ') || null
  }

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime | null
}