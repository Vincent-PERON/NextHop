import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Équipements de découverte SNMP : entité propre à l'IPAM (Administration › IPAM), indépendante des équipements de baie.
 * Les équipements de baie déjà utilisés par un sous-réseau sont copiés (secrets chiffrés conservés tels quels) et le
 * sous-réseau est repointé vers la copie. MariaDB ne défait pas les DDL : chaque étape est relançable.
 */
export default class extends BaseSchema {
  async up() {
    if (!(await this.schema.hasTable('snmp_devices'))) {
      this.schema.createTable('snmp_devices', (t) => {
        t.increments('id')
        t.string('name', 100).notNullable()
        t.string('host', 45).notNullable()
        t.enum('snmp_version', ['1', '2c', '3']).notNullable()
        t.text('snmp_community_enc').nullable()
        t.string('snmp_v3_username', 64).nullable()
        t.enum('snmp_v3_level', ['noAuthNoPriv', 'authNoPriv', 'authPriv']).nullable()
        t.string('snmp_v3_auth_protocol', 10).nullable()
        t.text('snmp_v3_auth_key_enc').nullable()
        t.string('snmp_v3_priv_protocol', 10).nullable()
        t.text('snmp_v3_priv_key_enc').nullable()
        t.string('description', 200).nullable()
        t.timestamp('created_at').notNullable().defaultTo(this.now())
        t.timestamp('updated_at').nullable()
      })
    }
    // Les DDL ci-dessus sont différés par Lucid : on les exécute avant de lire / copier les données.
    await this.defer(async (db) => {
      const fks = await db.rawQuery(
        "SELECT CONSTRAINT_NAME AS n, REFERENCED_TABLE_NAME AS r FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'subnets' AND COLUMN_NAME = 'scan_device_id' AND REFERENCED_TABLE_NAME IS NOT NULL"
      )
      const rows: { n: string; r: string }[] = fks[0]
      const onDevices = rows.find((r) => r.r === 'devices')
      if (onDevices) await db.rawQuery(`ALTER TABLE subnets DROP FOREIGN KEY \`${onDevices.n}\``)

      const used = await db.from('subnets').whereNotNull('scan_device_id').distinct('scan_device_id as id')
      const mapping = new Map<number, number>()
      for (const { id } of used) {
        const dev = await db.from('devices').where('id', id).first()
        if (!dev || !dev.management_ip || !dev.snmp_version) {
          await db.from('subnets').where('scan_device_id', id).update({ scan_device_id: null })
          continue
        }
        const [newId] = await db.table('snmp_devices').insert({
          name: dev.name ?? `Équipement #${dev.id}`,
          host: dev.management_ip,
          snmp_version: dev.snmp_version,
          snmp_community_enc: dev.snmp_community_enc ?? null,
          snmp_v3_username: dev.snmp_v3_username ?? null,
          snmp_v3_level: dev.snmp_v3_level ?? null,
          snmp_v3_auth_protocol: dev.snmp_v3_auth_protocol ?? null,
          snmp_v3_auth_key_enc: dev.snmp_v3_auth_key_enc ?? null,
          snmp_v3_priv_protocol: dev.snmp_v3_priv_protocol ?? null,
          snmp_v3_priv_key_enc: dev.snmp_v3_priv_key_enc ?? null,
        })
        mapping.set(Number(id), Number(newId))
      }
      if (mapping.size) {
        // Un seul UPDATE : les nouveaux ids peuvent coïncider avec d'anciens ids d'équipements de baie.
        const olds = [...mapping.keys()]
        const cases = olds.map(() => 'WHEN ? THEN ?').join(' ')
        const bindings = olds.flatMap((o) => [o, mapping.get(o)!])
        await db.rawQuery(`UPDATE subnets SET scan_device_id = CASE scan_device_id ${cases} END WHERE scan_device_id IN (${olds.map(() => '?').join(',')})`, [...bindings, ...olds])
      }
      if (!(await db.rawQuery("SELECT 1 FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'subnets' AND COLUMN_NAME = 'scan_device_id' AND REFERENCED_TABLE_NAME = 'snmp_devices'"))[0].length) {
        await db.rawQuery('ALTER TABLE subnets ADD CONSTRAINT subnets_scan_device_id_snmp_foreign FOREIGN KEY (scan_device_id) REFERENCES snmp_devices (id) ON DELETE SET NULL')
      }
    })
  }

  async down() {
    await this.defer(async (db) => {
      await db.rawQuery('ALTER TABLE subnets DROP FOREIGN KEY subnets_scan_device_id_snmp_foreign').catch(() => {})
      await db.from('subnets').update({ scan_device_id: null })
      await db.rawQuery('ALTER TABLE subnets ADD CONSTRAINT subnets_scan_device_id_foreign FOREIGN KEY (scan_device_id) REFERENCES devices (id) ON DELETE SET NULL')
    })
    this.schema.dropTableIfExists('snmp_devices')
  }
}
