import { BaseSchema } from '@adonisjs/lucid/schema'
import { syncManufacturers } from '#services/equipment_catalog'

/**
 * Fabricants courants (réseau, serveurs, stockage, énergie, téléphonie, sûreté…) pour les bases déjà déployées.
 * Données seules : aucune structure ne change, aucun fabricant existant n'est modifié.
 */
export default class extends BaseSchema {
  async up() {
    this.defer(async (db) => {
      await syncManufacturers(db)
    })
  }

  async down() {
    // Les fabricants ajoutés peuvent être utilisés par des modèles d'équipement : rien n'est supprimé.
  }
}
