import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('sites', (t) => {
      t.string('initials', 6).nullable()
    })
  }

  async down() {
    this.schema.alterTable('sites', (t) => {
      t.dropColumn('initials')
    })
  }
}
