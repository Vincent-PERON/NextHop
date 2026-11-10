import { BaseSchema } from '@adonisjs/lucid/schema'

/** Logo de la société (PNG / JPEG / WebP, 160 × 40 px maximum) : stocké en base, comme les images d'équipement. */
export default class extends BaseSchema {
  protected tableName = 'company_settings'

  async up() {
    this.schema.alterTable(this.tableName, (t) => {
      t.specificType('logo', 'mediumblob').nullable()
      t.string('logo_mime', 30).nullable()
      t.integer('logo_width').unsigned().nullable()
      t.integer('logo_height').unsigned().nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (t) => {
      t.dropColumn('logo')
      t.dropColumn('logo_mime')
      t.dropColumn('logo_width')
      t.dropColumn('logo_height')
    })
  }
}
