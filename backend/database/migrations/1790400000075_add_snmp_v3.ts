import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * SNMP v3 (USM) sur les équipements : utilisateur, niveau de sécurité, protocoles et clés d'authentification / de
 * confidentialité. Les clés sont chiffrées au repos (comme la communauté v1/v2c) et ne sont jamais renvoyées par l'API.
 * MariaDB ne défait pas les ALTER TABLE : chaque étape vérifie l'état de la base pour pouvoir être relancée.
 */
export default class extends BaseSchema {
  protected tableName = 'devices'

  async up() {
    await this.db.rawQuery("ALTER TABLE devices MODIFY snmp_version ENUM('1','2c','3') NULL")
    const add = async (column: string, build: (t: any) => void) => {
      if (!(await this.schema.hasColumn(this.tableName, column))) this.schema.alterTable(this.tableName, build)
    }
    await add('snmp_v3_username', (t) => t.string('snmp_v3_username', 64).nullable())
    await add('snmp_v3_level', (t) => t.enum('snmp_v3_level', ['noAuthNoPriv', 'authNoPriv', 'authPriv']).nullable())
    await add('snmp_v3_auth_protocol', (t) => t.string('snmp_v3_auth_protocol', 10).nullable())
    await add('snmp_v3_auth_key_enc', (t) => t.text('snmp_v3_auth_key_enc').nullable())
    await add('snmp_v3_priv_protocol', (t) => t.string('snmp_v3_priv_protocol', 10).nullable())
    await add('snmp_v3_priv_key_enc', (t) => t.text('snmp_v3_priv_key_enc').nullable())
  }

  async down() {
    await this.db.rawQuery("UPDATE devices SET snmp_version = NULL WHERE snmp_version = '3'")
    await this.db.rawQuery("ALTER TABLE devices MODIFY snmp_version ENUM('1','2c') NULL")
    for (const column of ['snmp_v3_username', 'snmp_v3_level', 'snmp_v3_auth_protocol', 'snmp_v3_auth_key_enc', 'snmp_v3_priv_protocol', 'snmp_v3_priv_key_enc']) {
      if (await this.schema.hasColumn(this.tableName, column)) this.schema.alterTable(this.tableName, (t) => t.dropColumn(column))
    }
  }
}
