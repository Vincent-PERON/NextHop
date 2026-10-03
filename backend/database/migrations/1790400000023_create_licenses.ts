import { BaseSchema } from '@adonisjs/lucid/schema'

/** Licence active (ligne unique, id = 1) : le blob .lic brut, signature/chiffrement vérifiés à chaque lecture. */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('licenses', (t) => {
      t.integer('id').unsigned().primary()
      t.text('raw').notNullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable('licenses')
  }
}
