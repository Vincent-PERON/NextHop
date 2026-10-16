import { BaseSchema } from '@adonisjs/lucid/schema'

/** Module de mise à jour : réglage de la vérification (ligne unique, id = 1) et historique des versions installées. */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('update_settings', (t) => {
      t.integer('id').unsigned().primary()
      // Désactivée par défaut : la vérification est le seul appel sortant de l'application, elle se choisit explicitement.
      t.boolean('enabled').notNullable().defaultTo(false)
      t.string('manifest_url', 500).nullable()
      t.timestamp('last_checked_at').nullable()
      t.string('last_error', 300).nullable()
      // Dernier manifeste valide reçu (JSON d'origine, revalidé à la lecture) : l'écran reste utilisable hors ligne.
      t.text('cached_manifest', 'mediumtext').nullable()
      // Dernière version vue au démarrage : un changement = une mise à jour appliquée.
      t.string('installed_version', 50).nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })

    this.schema.createTable('update_history', (t) => {
      t.increments('id')
      t.string('from_version', 50).nullable()
      t.string('to_version', 50).notNullable()
      t.timestamp('applied_at').notNullable()
    })
  }

  async down() {
    this.schema.dropTable('update_history')
    this.schema.dropTable('update_settings')
  }
}
