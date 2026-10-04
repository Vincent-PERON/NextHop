import { BaseSchema } from '@adonisjs/lucid/schema'

/** Identité de l'installation (ligne unique, id = 1) : l'identifiant est créé au premier besoin, voir #services/instance. */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('instance_identities', (t) => {
      t.integer('id').unsigned().primary()
      t.string('uuid', 36).notNullable()
      t.timestamp('created_at').notNullable()
    })
  }

  async down() {
    this.schema.dropTable('instance_identities')
  }
}
