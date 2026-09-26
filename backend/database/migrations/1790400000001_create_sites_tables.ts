import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.createTable('site_groups', (t) => {
      t.increments('id')
      t.string('name', 100).notNullable()
      t.string('slug', 100).notNullable().unique()
      t.string('description', 200).nullable()
      t.integer('parent_id').unsigned().nullable().references('id').inTable('site_groups').onDelete('SET NULL')
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.unique(['parent_id', 'name'])
    })

    this.schema.createTable('sites', (t) => {
      t.increments('id')
      t.string('name', 100).notNullable().unique()
      t.string('slug', 100).notNullable().unique()
      t.enum('status', ['active', 'planned', 'staging', 'decommissioning', 'retired']).notNullable().defaultTo('active')
      t.integer('site_group_id').unsigned().nullable().references('id').inTable('site_groups').onDelete('SET NULL')
      t.string('facility', 100).nullable()
      t.string('physical_address', 200).nullable()
      t.decimal('latitude', 8, 6).nullable()
      t.decimal('longitude', 9, 6).nullable()
      t.string('contact_name', 100).nullable()
      t.string('contact_email', 254).nullable()
      t.string('description', 200).nullable()
      t.text('comments').nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable('sites')
    this.schema.dropTable('site_groups')
  }
}
