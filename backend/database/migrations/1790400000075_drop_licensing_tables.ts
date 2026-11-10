import { BaseSchema } from '@adonisjs/lucid/schema'

/** Le système de licence a été retiré (application open source et gratuite) : suppression des tables devenues inutiles. */
export default class extends BaseSchema {
  async up() {
    this.schema.dropTableIfExists('licenses')
    this.schema.dropTableIfExists('instance_identities')
  }

  async down() {
    // Irréversible : les licences n'existent plus.
  }
}
