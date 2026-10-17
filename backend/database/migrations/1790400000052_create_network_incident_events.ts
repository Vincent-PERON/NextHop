import { BaseSchema } from '@adonisjs/lucid/schema'

/** Chronologie d'un incident : constats, communications, décisions (les changements y sont affichés à part, par leur date). */
export default class extends BaseSchema {
  protected tableName = 'network_incident_events'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.increments('id')
      t.integer('incident_id').unsigned().notNullable().references('id').inTable('network_incidents').onDelete('CASCADE')
      t.timestamp('occurred_at').notNullable()
      t.string('text', 500).notNullable()
      t.integer('author_id').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL')
      t.timestamp('created_at').notNullable()
      t.index(['incident_id', 'occurred_at'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
