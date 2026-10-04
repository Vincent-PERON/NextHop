import { BaseSchema } from '@adonisjs/lucid/schema'

/** Plusieurs photos par baie/ronde (pas de contrainte d'unicité, contrairement à `device_images`). */
export default class extends BaseSchema {
  protected tableName = 'rack_inspection_photos'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.increments('id')
      t.integer('rack_entry_id').unsigned().notNullable().references('id').inTable('rack_inspection_rack_entries').onDelete('CASCADE')
      // Généré côté appareil hors-ligne : clé d'idempotence pour la synchronisation (évite les doublons en cas de retry).
      t.string('client_uuid', 36).notNullable().unique()
      t.specificType('data', 'LONGBLOB').notNullable()
      t.string('mime', 50).notNullable()
      t.integer('size').unsigned().notNullable()
      t.timestamp('taken_at').nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
