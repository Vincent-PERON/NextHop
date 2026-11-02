import { BaseSchema } from '@adonisjs/lucid/schema'
import { syncEquipmentCatalog } from '#services/equipment_catalog'

/**
 * Référentiels d'équipement enrichis, trois notions distinctes :
 *  - type (equipment_kinds) : ce qu'est l'équipement (Switch, Onduleur…), classé par catégorie ; à ne pas confondre avec
 *    device_types, qui reste le modèle matériel d'un fabricant (hauteur en U, référence…) ;
 *  - rôle (device_roles) : sa fonction dans l'infrastructure, désormais classé par catégorie ;
 *  - statut (devices.status) : son état de vie, deux valeurs ajoutées (préproduction, test / lab).
 * Les valeurs livrées sont insérées ici (bases déjà déployées) sans toucher à l'existant, puis par le seeder à la demande.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('equipment_kinds', (t) => {
      t.increments('id')
      t.string('name', 100).notNullable().unique()
      t.string('slug', 100).notNullable().unique()
      t.string('category', 60).notNullable()
      t.string('description', 200).nullable()
      t.string('color', 6).notNullable().defaultTo('9e9e9e')
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.index(['category'])
    })
    this.schema.alterTable('device_roles', (t) => {
      t.string('category', 60).nullable()
      t.index(['category'])
    })
    // Colonne puis clé étrangère en « ALTER » séparés, la vérification des clés étant suspendue : MariaDB ajoute alors la
    // contrainte sur place, sans reconstruire (ni renommer les fichiers de) la table des équipements.
    this.schema.alterTable('devices', (t) => {
      t.integer('kind_id').unsigned().nullable()
    })
    this.schema.raw('SET FOREIGN_KEY_CHECKS = 0')
    this.schema.raw('ALTER TABLE devices ADD CONSTRAINT devices_kind_id_foreign FOREIGN KEY (kind_id) REFERENCES equipment_kinds (id) ON DELETE SET NULL')
    this.schema.raw('SET FOREIGN_KEY_CHECKS = 1')
    this.schema.raw(
      "ALTER TABLE devices MODIFY status ENUM('active','planned','staged','failed','inventory','decommissioning','offline','preproduction','lab') NOT NULL DEFAULT 'active'"
    )
    this.defer(async (db) => {
      await syncEquipmentCatalog(db)
    })
  }

  async down() {
    this.defer(async (db) => {
      const row = await db.from('devices').whereIn('status', ['preproduction', 'lab']).count('* as n').first()
      if (Number(row?.n ?? 0) > 0) throw new Error('Des équipements sont en préproduction ou en test / lab : retour arrière refusé.')
    })
    this.schema.raw(
      "ALTER TABLE devices MODIFY status ENUM('active','planned','staged','failed','inventory','decommissioning','offline') NOT NULL DEFAULT 'active'"
    )
    this.schema.alterTable('devices', (t) => {
      t.dropForeign(['kind_id'])
      t.dropColumn('kind_id')
    })
    this.schema.alterTable('device_roles', (t) => {
      t.dropIndex(['category'])
      t.dropColumn('category')
    })
    this.schema.dropTable('equipment_kinds')
  }
}
