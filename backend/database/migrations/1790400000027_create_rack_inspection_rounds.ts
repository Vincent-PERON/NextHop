import { BaseSchema } from '@adonisjs/lucid/schema'

/** Une occurrence de ronde (ex. « ronde d'avril ») : snapshot des baies d'un site à une échéance donnée. */
export default class extends BaseSchema {
  protected tableName = 'rack_inspection_rounds'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.increments('id')
      t.integer('site_id').unsigned().notNullable().references('id').inTable('sites').onDelete('CASCADE')
      t.integer('schedule_id').unsigned().nullable().references('id').inTable('rack_inspection_schedules').onDelete('SET NULL')
      t.date('due_date').notNullable()
      t.string('label', 120).notNullable()
      t.enum('status', ['pending', 'in_progress', 'completed']).notNullable().defaultTo('pending')
      t.timestamp('started_at').nullable()
      t.timestamp('completed_at').nullable()
      t.integer('completed_by_user_id').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL')
      // Stocké en base (pas sur disque) : le conteneur backend tourne en lecture seule, sans volume dédié.
      t.specificType('report_pdf', 'LONGBLOB').nullable()
      t.timestamp('report_generated_at').nullable()
      t.timestamp('report_sent_at').nullable()
      t.json('report_recipients_snapshot').nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.unique(['site_id', 'due_date'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
