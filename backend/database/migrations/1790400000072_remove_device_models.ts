import { BaseSchema } from '@adonisjs/lucid/schema'
import { DateTime } from 'luxon'

/**
 * Suppression du « modèle matériel » (device_types) : le type d'équipement (equipment_kinds) devient obligatoire et
 * ce que portait le modèle passe sur l'équipement lui-même :
 *  - hauteur en U (devices.u_height, remplace la surcharge u_height_override : valeur effective, surcharge comprise) ;
 *  - pleine profondeur (devices.is_full_depth) ;
 *  - fabricant (devices.manufacturer_id, facultatif).
 * Les équipements sans type sont rattachés à « Autre ». Le nom du modèle, la référence et le flux d'air ne sont plus
 * portés par l'application : la table device_types n'est ni supprimée ni lue (aucune donnée perdue), son lien vers les
 * fabricants est retiré pour qu'elle ne bloque rien. Elle peut être supprimée à la main.
 *
 * MariaDB ne défait pas les ALTER TABLE : chaque étape vérifie l'état de la base pour que la migration puisse être
 * relancée après une interruption.
 */
export default class extends BaseSchema {
  async up() {
    this.defer(async (db) => {
      const hasColumn = async (table: string, column: string) => (await db.rawQuery(`SHOW COLUMNS FROM ${table} LIKE ?`, [column]))[0].length > 0
      const hasForeignKey = async (table: string, name: string) =>
        (
          await db.rawQuery(
            "SELECT 1 FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ? AND CONSTRAINT_TYPE = 'FOREIGN KEY'",
            [table, name]
          )
        )[0].length > 0

      if (!(await hasColumn('devices', 'u_height'))) await db.rawQuery('ALTER TABLE devices ADD COLUMN u_height DECIMAL(4,1) NOT NULL DEFAULT 1')
      if (!(await hasColumn('devices', 'is_full_depth'))) await db.rawQuery('ALTER TABLE devices ADD COLUMN is_full_depth TINYINT(1) NOT NULL DEFAULT 1')
      if (!(await hasColumn('devices', 'manufacturer_id'))) await db.rawQuery('ALTER TABLE devices ADD COLUMN manufacturer_id INT UNSIGNED NULL')

      if (await hasColumn('devices', 'device_type_id')) {
        await db.rawQuery(
          `UPDATE devices d JOIN device_types t ON t.id = d.device_type_id
           SET d.u_height = COALESCE(d.u_height_override, t.u_height), d.is_full_depth = t.is_full_depth, d.manufacturer_id = t.manufacturer_id`
        )
      }

      let other = await db.from('equipment_kinds').where('slug', 'autre').first()
      if (!other) {
        const [id] = await db.table('equipment_kinds').insert({
          name: 'Autre', slug: 'autre', category: 'Accessoires', color: '9ca3af', created_at: DateTime.now().toSQL({ includeOffset: false }),
        })
        other = { id }
      }
      await db.from('devices').whereNull('kind_id').update({ kind_id: other.id })

      // Une autorisation ne peut plus viser un type d'objet qui n'existe plus.
      for (const p of await db.from('object_permissions').select('id', 'object_types')) {
        const types: string[] = typeof p.object_types === 'string' ? JSON.parse(p.object_types) : p.object_types
        if (types.includes('device_type')) {
          await db.from('object_permissions').where('id', p.id).update({ object_types: JSON.stringify(types.filter((x) => x !== 'device_type')) })
        }
      }

      // Contraintes retirées / ajoutées en « ALTER » séparés, vérification des clés suspendue (voir la migration 70).
      await db.rawQuery('SET FOREIGN_KEY_CHECKS = 0')
      if (await hasForeignKey('devices', 'devices_device_type_id_foreign')) await db.rawQuery('ALTER TABLE devices DROP FOREIGN KEY devices_device_type_id_foreign')
      if (await hasColumn('devices', 'device_type_id')) await db.rawQuery('ALTER TABLE devices DROP COLUMN device_type_id')
      if (await hasColumn('devices', 'u_height_override')) await db.rawQuery('ALTER TABLE devices DROP COLUMN u_height_override')
      if (!(await hasForeignKey('devices', 'devices_manufacturer_id_foreign'))) {
        await db.rawQuery('ALTER TABLE devices ADD CONSTRAINT devices_manufacturer_id_foreign FOREIGN KEY (manufacturer_id) REFERENCES manufacturers (id) ON DELETE SET NULL')
      }
      if (await hasForeignKey('device_types', 'device_types_manufacturer_id_foreign')) {
        await db.rawQuery('ALTER TABLE device_types DROP FOREIGN KEY device_types_manufacturer_id_foreign') // ne doit pas bloquer la suppression d'un fabricant
      }
      await db.rawQuery('SET FOREIGN_KEY_CHECKS = 1')
    })
  }

  async down() {
    throw new Error('Retour arrière impossible : le modèle matériel a été retiré (la table device_types est conservée telle quelle).')
  }
}
