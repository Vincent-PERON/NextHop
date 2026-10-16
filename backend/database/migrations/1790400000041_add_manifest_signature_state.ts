import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Manifeste de mises à jour signé : mémorise la date d'émission (signée) du dernier manifeste accepté pour refuser un
 * rejeu d'une version plus ancienne. Le manifeste mémorisé avant la signature n'est pas authentifié : on le purge,
 * la prochaine vérification récupère un manifeste signé.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('update_settings', (t) => {
      t.timestamp('manifest_issued_at').nullable()
    })
    this.defer(async (db) => {
      await db.from('update_settings').update({ cached_manifest: null, last_checked_at: null, last_error: null })
    })
  }

  async down() {
    this.schema.alterTable('update_settings', (t) => {
      t.dropColumn('manifest_issued_at')
    })
  }
}
