import { BaseSchema } from '@adonisjs/lucid/schema'

/** Modèle global d'items de checklist pour la ronde des baies (façon `custom_fields`, réponse toujours booléenne). */
export default class extends BaseSchema {
  protected tableName = 'rack_inspection_checklist_items'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.increments('id')
      t.string('label', 255).notNullable()
      t.text('description').nullable()
      t.boolean('required').notNullable().defaultTo(true)
      t.integer('position').unsigned().notNullable().defaultTo(0)
      t.boolean('active').notNullable().defaultTo(true)
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
