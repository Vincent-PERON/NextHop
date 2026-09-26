import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('subnets', (t) => {
      t.string('gateway', 45).nullable()
      t.smallint('vlan_id').unsigned().nullable()
      t.string('vlan_name', 64).nullable()
    })
    // Rattache chaque entrée d'audit d'adresse IP à son sous-réseau (changelog par sous-réseau)
    this.schema.alterTable('audit_logs', (t) => {
      t.integer('subnet_id').unsigned().nullable()
      t.index(['subnet_id', 'entity_type'])
    })
    this.defer(async (db) => {
      await db.rawQuery(
        "UPDATE audit_logs a JOIN ip_addresses i ON a.entity_id = i.id SET a.subnet_id = i.subnet_id WHERE a.entity_type = 'ip_address'"
      )
    })
  }

  async down() {
    this.schema.alterTable('audit_logs', (t) => {
      t.dropIndex(['subnet_id', 'entity_type'])
      t.dropColumn('subnet_id')
    })
    this.schema.alterTable('subnets', (t) => {
      t.dropColumn('gateway')
      t.dropColumn('vlan_id')
      t.dropColumn('vlan_name')
    })
  }
}
