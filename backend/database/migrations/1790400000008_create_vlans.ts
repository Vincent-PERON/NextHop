import { BaseSchema } from '@adonisjs/lucid/schema'

// Étape 1/2 : référentiel de VLAN + reprise des VLAN saisis librement sur les sous-réseaux.
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('vlans', (t) => {
      t.increments('id')
      t.smallint('vid').unsigned().notNullable().unique()
      t.string('name', 64).notNullable()
      t.string('description', 200).nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })

    this.schema.alterTable('subnets', (t) => {
      t.integer('vlan_ref').unsigned().nullable().references('id').inTable('vlans').onDelete('RESTRICT')
    })

    this.defer(async (db) => {
      await db.rawQuery(
        `INSERT INTO vlans (vid, name, created_at)
         SELECT vlan_id, COALESCE(MAX(vlan_name), CONCAT('VLAN ', vlan_id)), NOW()
         FROM subnets WHERE vlan_id IS NOT NULL GROUP BY vlan_id`
      )
      await db.rawQuery('UPDATE subnets s JOIN vlans v ON v.vid = s.vlan_id SET s.vlan_ref = v.id WHERE s.vlan_id IS NOT NULL')
    })
  }

  async down() {
    this.schema.alterTable('subnets', (t) => {
      t.dropForeign(['vlan_ref'])
    })
    this.schema.alterTable('subnets', (t) => {
      t.dropColumn('vlan_ref')
    })
    this.schema.dropTable('vlans')
  }
}
