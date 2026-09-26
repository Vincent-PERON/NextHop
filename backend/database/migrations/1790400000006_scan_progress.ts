import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('scans', (t) => {
      t.integer('processed').unsigned().notNullable().defaultTo(0)
      t.integer('estimated_seconds').unsigned().notNullable().defaultTo(0)
      t.string('phase', 20).nullable()
    })
    // 'status' = scan d'état (ping des adresses enregistrées) ; ping/nmap/snmp = méthodes de découverte
    this.schema.raw("ALTER TABLE scans MODIFY type ENUM('ping','nmap','snmp','status') NOT NULL")
  }

  async down() {
    this.schema.raw("ALTER TABLE scans MODIFY type ENUM('ping','nmap','snmp') NOT NULL")
    this.schema.alterTable('scans', (t) => {
      t.dropColumn('processed')
      t.dropColumn('estimated_seconds')
      t.dropColumn('phase')
    })
  }
}
