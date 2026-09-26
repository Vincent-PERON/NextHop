import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // Un fournisseur par type ; la configuration non secrète est en JSON, le secret (mot de passe LDAP / secret client) chiffré.
    this.schema.createTable('auth_providers', (t) => {
      t.increments('id')
      t.enum('type', ['ldap', 'microsoft', 'google']).notNullable().unique()
      t.boolean('enabled').notNullable().defaultTo(false)
      t.string('label', 60).notNullable()
      t.json('config').notNullable()
      t.text('secret_enc').nullable()
      t.boolean('auto_create').notNullable().defaultTo(false)
      t.integer('default_group_id').unsigned().nullable().references('id').inTable('groups').onDelete('SET NULL')
      t.timestamp('created_at').notNullable()
      t.timestamp('updated_at').nullable()
    })

    // Lien stable entre un compte local et une identité externe (l'e-mail n'est utilisé que pour le premier rapprochement).
    this.schema.createTable('user_identities', (t) => {
      t.increments('id')
      t.integer('user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE')
      t.enum('provider_type', ['ldap', 'microsoft', 'google']).notNullable()
      t.string('subject', 255).notNullable()
      t.timestamp('created_at').notNullable()
      t.unique(['provider_type', 'subject'])
      t.index(['user_id'])
    })

    // Billets à usage unique (60 s) échangés par le navigateur contre une session, après le retour du SSO.
    this.schema.createTable('sso_tickets', (t) => {
      t.increments('id')
      t.string('token_hash', 64).notNullable().unique()
      t.string('binding_hash', 64).notNullable()
      t.integer('user_id').unsigned().notNullable().references('id').inTable('users').onDelete('CASCADE')
      t.enum('provider_type', ['ldap', 'microsoft', 'google']).notNullable()
      t.timestamp('expires_at').notNullable()
    })
  }

  async down() {
    this.schema.dropTable('sso_tickets')
    this.schema.dropTable('user_identities')
    this.schema.dropTable('auth_providers')
  }
}
