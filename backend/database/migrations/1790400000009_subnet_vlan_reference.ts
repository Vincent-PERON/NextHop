import { BaseSchema } from '@adonisjs/lucid/schema'

// Étape 2/2 : l'ancien numéro/nom libres sont remplacés par la clé étrangère vers `vlans`.
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('subnets', (t) => {
      t.dropColumn('vlan_id')
      t.dropColumn('vlan_name')
    })
    this.schema.alterTable('subnets', (t) => {
      t.renameColumn('vlan_ref', 'vlan_id')
    })
  }

  async down() {
    this.schema.alterTable('subnets', (t) => {
      t.renameColumn('vlan_id', 'vlan_ref')
    })
    this.schema.alterTable('subnets', (t) => {
      t.smallint('vlan_id').unsigned().nullable()
      t.string('vlan_name', 64).nullable()
    })
  }
}
