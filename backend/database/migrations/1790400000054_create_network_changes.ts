import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Module Exploitation — registre des modifications réseau (ajout de VLAN, changement de route, règle de pare-feu…).
 * DÉCLARATIF : c'est l'administrateur qui renseigne ce qu'il a fait, pourquoi et comment revenir en arrière.
 * Les champs de configuration (`commands`, `config_before`, `config_after`) sont du texte libre : l'application refuse d'y
 * enregistrer ce qui ressemble à un secret (voir #services/secret_scan).
 */
export default class extends BaseSchema {
  protected tableName = 'network_changes'

  async up() {
    this.schema.createTable(this.tableName, (t) => {
      t.increments('id')
      t.string('title', 200).notNullable()
      t.string('type', 30).notNullable() // vlan | route | firewall_rule | interface | nat | vpn | firmware | other
      t.string('reason', 20).notNullable().defaultTo('planned') // planned | incident
      t.string('status', 20).notNullable().defaultTo('planned') // planned | done | cancelled | rolled_back
      t.integer('incident_id').unsigned().nullable().references('id').inTable('network_incidents').onDelete('SET NULL')
      t.integer('site_id').unsigned().nullable().references('id').inTable('sites').onDelete('SET NULL')
      t.integer('author_id').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL')
      t.timestamp('planned_for').nullable()
      t.timestamp('performed_at').nullable()
      t.timestamp('rolled_back_at').nullable()
      t.text('description').nullable()
      t.text('commands').nullable()
      t.text('config_before').nullable()
      t.text('config_after').nullable()
      t.text('expected_impact').nullable()
      t.text('rollback_plan').notNullable()
      // motif d'une annulation ou d'un retour arrière
      t.text('status_note').nullable()
      t.string('external_ref', 100).nullable()
      // éléments concernés hors inventaire (ex. routeur de l'opérateur)
      t.string('other_targets', 300).nullable()
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
      t.index(['status'])
      t.index(['type'])
      t.index(['incident_id'])
      t.index(['site_id'])
      t.index(['performed_at'])
    })
  }

  async down() {
    this.schema.dropTable(this.tableName)
  }
}
