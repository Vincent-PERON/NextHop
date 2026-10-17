import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Source de configuration d'un équipement : comment NextHop s'y connecte (SSH ou API REST) pour lire sa configuration et
 * détecter, à intervalle régulier, les changements qui entrent dans le périmètre du registre.
 *  - secret_enc : mot de passe, clé privée SSH ou jeton d'API, CHIFFRÉ (clé de l'application), jamais renvoyé par l'API ;
 *  - host_fingerprint : empreinte du serveur SSH / du certificat TLS, approuvée par un administrateur (épinglée) ; une
 *    empreinte différente interrompt la collecte (équipement remplacé ou usurpation) ;
 *  - last_model : dernier modèle normalisé (VLAN L3, trunks, règles) — jamais la configuration brute.
 */
export default class extends BaseSchema {
  protected tableName = 'device_config_sources'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.increments('id')
      t.integer('device_id').unsigned().notNullable().unique().references('id').inTable('devices').onDelete('CASCADE')
      t.string('driver', 30).notNullable()
      t.string('host', 253).notNullable()
      t.integer('port').unsigned().notNullable()
      t.string('username', 100).nullable()
      t.string('auth_type', 10).notNullable() // password | key | token
      t.text('secret_enc').notNullable()
      t.string('host_fingerprint', 100).nullable()
      t.string('vdom', 31).nullable()
      t.boolean('legacy_ssh').notNullable().defaultTo(false)
      t.boolean('enabled').notNullable().defaultTo(true)
      t.integer('interval_minutes').unsigned().notNullable().defaultTo(60)
      t.timestamp('next_run_at').nullable()
      t.timestamp('running_since').nullable()
      t.timestamp('last_run_at').nullable()
      t.string('last_status', 10).notNullable().defaultTo('never') // never | ok | error
      t.string('last_error', 300).nullable()
      t.integer('last_changes_count').unsigned().notNullable().defaultTo(0)
      t.json('last_model').nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.index(['enabled', 'next_run_at'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
