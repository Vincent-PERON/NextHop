import { BaseSchema } from '@adonisjs/lucid/schema'

/** Le module de mise à jour est supprimé : ses tables (réglages, historique) ne servent plus. */
export default class extends BaseSchema {
  async up() {
    this.schema.dropTableIfExists('update_history')
    this.schema.dropTableIfExists('update_settings')
  }

  async down() {
    // pas de retour arrière : le module n'existe plus (voir les migrations 040 et 041 pour l'ancien schéma)
  }
}
