import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'device_images'

  async up() {
    // Stockée en base (et non sur disque) : le conteneur backend tourne en lecture seule, sans volume dédié à un stockage
    // de fichiers. Les images restent petites (photos d'équipement) et suivent naturellement les sauvegardes de la base.
    this.schema.createTable(this.tableName, (t) => {
      t.increments('id')
      t.integer('device_id').unsigned().notNullable().references('id').inTable('devices').onDelete('CASCADE')
      t.enum('face', ['front', 'rear']).notNullable()
      t.specificType('data', 'LONGBLOB').notNullable()
      t.string('mime', 50).notNullable()
      t.integer('size').unsigned().notNullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.unique(['device_id', 'face'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
