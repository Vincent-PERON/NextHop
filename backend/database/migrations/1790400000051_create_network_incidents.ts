import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Module Exploitation — incident réseau (ex. coupure du lien d'un opérateur) : il regroupe plusieurs changements,
 * porte une chronologie d'événements et des actions correctives. Registre DÉCLARATIF : rien n'y est écrit automatiquement.
 */
export default class extends BaseSchema {
  protected tableName = 'network_incidents'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.increments('id')
      t.string('title', 200).notNullable()
      // 'open' | 'resolved' (validé par l'application, plus simple à faire évoluer qu'un ENUM de base)
      t.string('status', 20).notNullable().defaultTo('open')
      t.timestamp('started_at').notNullable()
      t.timestamp('resolved_at').nullable()
      t.text('summary').nullable()
      t.text('impact').nullable()
      t.text('root_cause').nullable()
      // n° de ticket chez l'opérateur / le prestataire
      t.string('external_ref', 100).nullable()
      t.integer('site_id').unsigned().nullable().references('id').inTable('sites').onDelete('SET NULL')
      t.integer('author_id').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL')
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.index(['status', 'started_at'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
