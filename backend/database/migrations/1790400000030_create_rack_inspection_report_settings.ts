import { BaseSchema } from '@adonisjs/lucid/schema'

/** Destinataires du compte-rendu PDF de ronde (ligne unique, id = 1 — comme `smtp_settings`). */
export default class extends BaseSchema {
  protected tableName = 'rack_inspection_report_settings'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.integer('id').unsigned().primary()
      t.json('recipients').nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
