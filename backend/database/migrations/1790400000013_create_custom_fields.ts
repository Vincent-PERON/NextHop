import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('custom_fields', (t) => {
      t.increments('id')
      t.string('name', 40).notNullable().unique()
      t.string('label', 100).notNullable()
      t.enum('type', ['text', 'longtext', 'integer', 'boolean', 'date', 'select']).notNullable()
      t.boolean('required').notNullable().defaultTo(false)
      t.boolean('visible').notNullable().defaultTo(true)
      t.json('options').nullable()
      t.string('description', 200).nullable()
      t.integer('position').notNullable().defaultTo(0)
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })
    this.schema.alterTable('ip_addresses', (t) => {
      t.json('custom_fields').nullable()
    })
  }

  async down() {
    this.schema.alterTable('ip_addresses', (t) => {
      t.dropColumn('custom_fields')
    })
    this.schema.dropTable('custom_fields')
  }
}
