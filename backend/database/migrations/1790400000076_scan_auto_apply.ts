import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Ajout automatique des hôtes découverts : le scan peut enregistrer lui-même les adresses (option choisie au lancement),
 * et compléter les MAC / noms d'hôte vides des adresses déjà enregistrées.
 * La résolution DNS inverse devient active par défaut : sans elle, un scan ne remonte aucun nom d'hôte.
 */
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('scans', (t) => {
      t.boolean('auto_apply').notNullable().defaultTo(false)
      t.boolean('auto_fill').notNullable().defaultTo(false)
      t.integer('imported_count').unsigned().notNullable().defaultTo(0)
      t.integer('completed_count').unsigned().notNullable().defaultTo(0)
    })
    this.schema.alterTable('subnets', (t) => {
      t.boolean('resolve_dns').notNullable().defaultTo(true).alter()
    })
    this.defer(async (db) => {
      await db.from('subnets').update({ resolve_dns: true })
    })
  }

  async down() {
    this.schema.alterTable('subnets', (t) => {
      t.boolean('resolve_dns').notNullable().defaultTo(false).alter()
    })
    this.schema.alterTable('scans', (t) => {
      t.dropColumn('auto_apply')
      t.dropColumn('auto_fill')
      t.dropColumn('imported_count')
      t.dropColumn('completed_count')
    })
  }
}
