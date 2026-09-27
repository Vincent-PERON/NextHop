import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'racks'

  async up() {
    this.schema.alterTable(this.tableName, (t) => {
      t.string('location', 100).nullable()
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (t) => {
      t.dropColumn('location')
    })
  }
}
