import { BaseSchema } from '@adonisjs/lucid/schema'

/** Interrupteurs « module activé / désactivé », pilotés par l'écran Administration → Modules. */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('module_settings', (t) => {
      t.integer('id').unsigned().primary()
      t.boolean('pabx_circuit_enabled').notNullable().defaultTo(false)
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })
  }

  async down() {
    this.schema.dropTable('module_settings')
  }
}
