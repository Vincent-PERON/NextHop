import { BaseSchema } from '@adonisjs/lucid/schema'

/** Une ligne par baie dans une ronde (snapshot pris à la création de la ronde). */
export default class extends BaseSchema {
  protected tableName = 'rack_inspection_rack_entries'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.increments('id')
      t.integer('round_id').unsigned().notNullable().references('id').inTable('rack_inspection_rounds').onDelete('CASCADE')
      // RESTRICT : une baie ayant un historique de rondes ne doit pas pouvoir être supprimée (préserve l'historique).
      t.integer('rack_id').unsigned().notNullable().references('id').inTable('racks').onDelete('RESTRICT')
      t.enum('status', ['pending', 'done']).notNullable().defaultTo('pending')
      t.json('checklist_values').nullable()
      t.text('comment').nullable()
      t.timestamp('completed_at').nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.unique(['round_id', 'rack_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
