import { BaseSchema } from '@adonisjs/lucid/schema'

/** Nom et coordonnées de la société (ligne unique, id = 1) : repris dans l'en-tête de l'export PDF des baies. */
export default class extends BaseSchema {
  protected tableName = 'company_settings'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.integer('id').unsigned().primary()
      t.string('name', 150).nullable()
      t.string('address', 300).nullable()
      t.string('postal_code', 20).nullable()
      t.string('city', 100).nullable()
      t.string('country', 100).nullable()
      t.string('phone', 40).nullable()
      t.string('email', 254).nullable()
      t.string('website', 200).nullable()
      t.string('registration', 100).nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
