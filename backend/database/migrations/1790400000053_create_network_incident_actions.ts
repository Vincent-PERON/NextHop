import { BaseSchema } from '@adonisjs/lucid/schema'

/** Actions correctives d'un incident (ex. « Paramétrer le SD-WAN du pare-feu ») : à faire, puis faites. */
export default class extends BaseSchema {
  protected tableName = 'network_incident_actions'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.increments('id')
      t.integer('incident_id').unsigned().notNullable().references('id').inTable('network_incidents').onDelete('CASCADE')
      t.string('text', 500).notNullable()
      t.string('status', 20).notNullable().defaultTo('todo') // 'todo' | 'done'
      t.timestamp('done_at').nullable()
      t.timestamp('created_at').notNullable()
      t.index(['incident_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
