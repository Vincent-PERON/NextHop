import { BaseSchema } from '@adonisjs/lucid/schema'

// Utilisateurs à la NetBox : prénom / nom, actif, super-utilisateur.
// Les comptes existants deviennent super-utilisateurs (ils avaient déjà tous les droits).
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('users', (t) => {
      t.string('first_name', 100).nullable()
      t.string('last_name', 100).nullable()
      t.boolean('is_active').notNullable().defaultTo(true)
      t.boolean('is_superuser').notNullable().defaultTo(false)
    })
    this.schema.raw('UPDATE users SET first_name = full_name, is_superuser = 1')
    this.schema.alterTable('users', (t) => {
      t.dropColumn('full_name')
    })
  }

  async down() {
    this.schema.alterTable('users', (t) => {
      t.string('full_name').nullable()
    })
    this.schema.raw("UPDATE users SET full_name = NULLIF(TRIM(CONCAT_WS(' ', first_name, last_name)), '')")
    this.schema.alterTable('users', (t) => {
      t.dropColumn('first_name')
      t.dropColumn('last_name')
      t.dropColumn('is_active')
      t.dropColumn('is_superuser')
    })
  }
}
