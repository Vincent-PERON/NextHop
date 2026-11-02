import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'rack_photos'

  async up() {
    // Photos ajoutées à la main sur la fiche d'une baie (indépendantes des rondes). Stockées en base comme les images
    // d'équipement : le conteneur backend est en lecture seule et les photos suivent les sauvegardes de la base.
    this.schema.createTable(this.tableName, (t) => {
      t.increments('id')
      t.integer('rack_id').unsigned().notNullable().references('id').inTable('racks').onDelete('CASCADE')
      t.specificType('data', 'LONGBLOB').notNullable()
      t.string('mime', 50).notNullable()
      t.integer('size').unsigned().notNullable()
      t.string('caption', 200).nullable()
      t.integer('created_by_user_id').unsigned().nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.index(['rack_id'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
