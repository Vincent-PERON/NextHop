import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // Circuit fibre optique de bout en bout (port source -> une ou plusieurs rocades -> prise/terminaison),
    // sur le même principe que les circuits PABX, avec en plus le type de fibre et le connecteur à chaque
    // extrémité (une même jarretière peut avoir un connecteur différent de chaque côté, ex. SC / LC).
    this.schema.createTable('fiber_circuits', (t) => {
      t.increments('id')
      t.string('name', 150).notNullable()
      t.string('source_port', 50).notNullable()
      t.string('endpoint_label', 150).nullable()
      t.text('description').nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })

    // Une rocade = un passage par un port de brassage optique (baie + port, texte libre, non vérifié), avec le
    // connecteur et le type de fibre propres à cette extrémité précise.
    this.schema.createTable('fiber_circuit_hops', (t) => {
      t.increments('id')
      t.integer('circuit_id').unsigned().notNullable().references('id').inTable('fiber_circuits').onDelete('CASCADE')
      t.smallint('position').unsigned().notNullable()
      t.string('rack_label', 100).notNullable()
      t.string('port', 50).notNullable()
      t.enum('connector', ['LC', 'ST', 'SC']).notNullable()
      t.enum('fiber_type', ['OS1', 'OS2', 'OM1', 'OM2', 'OM3', 'OM4']).notNullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.unique(['circuit_id', 'position'])
    })
  }

  async down() {
    this.schema.dropTable('fiber_circuit_hops')
    this.schema.dropTable('fiber_circuits')
  }
}
