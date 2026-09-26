import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('groups', (t) => {
      t.increments('id')
      t.string('name', 100).notNullable().unique()
      t.string('description', 200).nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })

    this.schema.createTable('object_permissions', (t) => {
      t.increments('id')
      t.string('name', 100).notNullable().unique()
      t.string('description', 200).nullable()
      t.boolean('enabled').notNullable().defaultTo(true)
      t.json('object_types').notNullable()
      t.json('actions').notNullable()
      t.json('constraints').nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })

    this.schema.createTable('user_groups', (t) => {
      t.integer('user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE')
      t.integer('group_id').unsigned().notNullable().references('id').inTable('groups').onDelete('CASCADE')
      t.primary(['user_id', 'group_id'])
    })
    this.schema.createTable('user_permissions', (t) => {
      t.integer('user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE')
      t.integer('permission_id').unsigned().notNullable().references('id').inTable('object_permissions').onDelete('CASCADE')
      t.primary(['user_id', 'permission_id'])
    })
    this.schema.createTable('group_permissions', (t) => {
      t.integer('group_id').unsigned().notNullable().references('id').inTable('groups').onDelete('CASCADE')
      t.integer('permission_id').unsigned().notNullable().references('id').inTable('object_permissions').onDelete('CASCADE')
      t.primary(['group_id', 'permission_id'])
    })
  }

  async down() {
    this.schema.dropTable('group_permissions')
    this.schema.dropTable('user_permissions')
    this.schema.dropTable('user_groups')
    this.schema.dropTable('object_permissions')
    this.schema.dropTable('groups')
  }
}
