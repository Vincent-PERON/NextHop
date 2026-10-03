import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('module_settings', (t) => {
      t.boolean('phpipam_import_enabled').notNullable().defaultTo(false)
    })
  }

  async down() {
    this.schema.alterTable('module_settings', (t) => {
      t.dropColumn('phpipam_import_enabled')
    })
  }
}
