import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // Circuit téléphonique de bout en bout (port PABX -> une ou plusieurs rocades -> prise murale), inspiré du
    // module Circuits de NetBox mais simplifié pour du câblage téléphonique interne.
    this.schema.createTable('pabx_circuits', (t) => {
      t.increments('id')
      t.string('name', 150).notNullable()
      t.string('pabx_port', 50).notNullable()
      t.string('endpoint_label', 150).nullable()
      t.text('description').nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })

    // Une rocade = un passage par un port de brassage (baie + port), dans l'ordre du circuit.
    // La baie est un simple texte libre (ex. « A »), sans lien avec les baies de l'inventaire physique.
    this.schema.createTable('pabx_circuit_hops', (t) => {
      t.increments('id')
      t.integer('circuit_id').unsigned().notNullable().references('id').inTable('pabx_circuits').onDelete('CASCADE')
      t.smallint('position').unsigned().notNullable()
      t.string('rack_label', 100).notNullable()
      t.string('port', 50).notNullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.unique(['circuit_id', 'position'])
    })
  }

  async down() {
    this.schema.dropTable('pabx_circuit_hops')
    this.schema.dropTable('pabx_circuits')
  }
}
