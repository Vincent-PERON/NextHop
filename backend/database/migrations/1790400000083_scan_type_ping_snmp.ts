import { BaseSchema } from '@adonisjs/lucid/schema'

/** Nouvelle méthode de scan « ping + ARP SNMP » : ping de chaque adresse, puis lecture de la table ARP de l'équipement de découverte. */
export default class extends BaseSchema {
  async up() {
    this.schema.raw("ALTER TABLE scans MODIFY type ENUM('ping','nmap','snmp','status','ping_snmp') NOT NULL")
  }

  async down() {
    this.schema.raw("DELETE FROM scans WHERE type = 'ping_snmp'")
    this.schema.raw("ALTER TABLE scans MODIFY type ENUM('ping','nmap','snmp','status') NOT NULL")
  }
}
