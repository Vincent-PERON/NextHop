import { BaseSchema } from '@adonisjs/lucid/schema'

/** SDA (numéros de sélection directe à l'arrivée) : un numéro, ou une plage « début → fin », rattaché à un site. */
export default class extends BaseSchema {
  protected tableName = 'sda_numbers'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.increments('id')
      t.integer('site_id').unsigned().notNullable().references('id').inTable('sites').onDelete('CASCADE')
      t.string('number', 30).notNullable()
      t.string('range_end', 30).nullable()
      t.string('label', 150).nullable()
      t.string('description', 200).nullable()
      t.timestamp('created_at').notNullable().defaultTo(this.now())
      t.timestamp('updated_at').nullable()
      t.index(['site_id'])
    })
  }

  async down() {
    this.schema.dropTableIfExists(this.tableName)
  }
}
