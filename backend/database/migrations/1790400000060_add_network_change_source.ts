import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Changements créés automatiquement par la collecte des configurations (module Exploitation).
 *  - source : « manual » (déclaré par un utilisateur) ou « auto » (détecté dans la configuration d'un équipement) ;
 *  - needs_review : un changement détecté automatiquement est « à qualifier » (motif, incident, retour arrière) tant qu'un
 *    utilisateur ne l'a pas relu.
 */
export default class extends BaseSchema {
  protected tableName = 'network_changes'

  async up() {
    this.schema.alterTable(this.tableName, (t) => {
      t.string('source', 10).notNullable().defaultTo('manual')
      t.boolean('needs_review').notNullable().defaultTo(false)
      t.index(['source'])
      t.index(['needs_review'])
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (t) => {
      t.dropIndex(['source'])
      t.dropIndex(['needs_review'])
      t.dropColumn('source')
      t.dropColumn('needs_review')
    })
  }
}
