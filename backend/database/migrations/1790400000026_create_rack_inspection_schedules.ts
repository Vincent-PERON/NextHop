import { BaseSchema } from '@adonisjs/lucid/schema'

/** Planning récurrent de ronde, un par site (périmètre d'une ronde = un site). */
export default class extends BaseSchema {
  protected tableName = 'rack_inspection_schedules'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.increments('id')
      t.integer('site_id').unsigned().notNullable().unique().references('id').inTable('sites').onDelete('CASCADE')
      t.integer('interval_months').unsigned().notNullable()
      t.date('next_due_date').notNullable()
      t.boolean('active').notNullable().defaultTo(true)
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
