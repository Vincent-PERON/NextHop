import { BaseSchema } from '@adonisjs/lucid/schema'

/** Équipements de l'inventaire concernés par un changement (alimente l'onglet « Changements » de la fiche équipement). */
export default class extends BaseSchema {
  protected tableName = 'network_change_devices'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.integer('change_id').unsigned().notNullable().references('id').inTable('network_changes').onDelete('CASCADE')
      t.integer('device_id').unsigned().notNullable().references('id').inTable('devices').onDelete('CASCADE')
      t.primary(['change_id', 'device_id'])
      t.index(['device_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
