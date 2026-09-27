import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'devices'

  async up() {
    this.schema.alterTable(this.tableName, (t) => {
      // Remplace, pour cet équipement précis, la hauteur définie par son type (ex. un boîtier 1U monté avec des rails 4U).
      t.decimal('u_height_override', 4, 1).nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (t) => {
      t.dropColumn('u_height_override')
    })
  }
}
