import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('users', (t) => {
      t.boolean('must_change_credentials').notNullable().defaultTo(false)
    })
  }

  async down() {
    this.schema.alterTable('users', (t) => {
      t.dropColumn('must_change_credentials')
    })
  }
}
