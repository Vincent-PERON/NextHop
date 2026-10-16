import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Annulation d'une ronde : la ronde n'est jamais supprimée, elle passe au statut « cancelled » (trace conservée dans les
 * rondes générées, avec qui l'a annulée et quand). Une ronde annulée n'est plus listée côté utilisateur et n'accepte plus
 * aucune modification.
 */
export default class extends BaseSchema {
  protected tableName = 'rack_inspection_rounds'

  async up() {
    this.schema.raw("ALTER TABLE rack_inspection_rounds MODIFY status ENUM('pending','in_progress','completed','cancelled') NOT NULL DEFAULT 'pending'")
    this.schema.alterTable(this.tableName, (t) => {
      t.timestamp('cancelled_at').nullable()
      t.integer('cancelled_by_user_id').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL')
    })
  }

  async down() {
    // Revenir en arrière effacerait la trace des rondes annulées : on refuse plutôt que de les faire revivre ou disparaître.
    this.defer(async (db) => {
      const row = await db.from(this.tableName).where('status', 'cancelled').count('* as n').first()
      if (Number(row?.n ?? 0) > 0) throw new Error('Des rondes annulées existent : retour arrière refusé (leur trace serait perdue).')
    })
    this.schema.alterTable(this.tableName, (t) => {
      t.dropForeign(['cancelled_by_user_id'])
      t.dropColumn('cancelled_by_user_id')
      t.dropColumn('cancelled_at')
    })
    this.schema.raw("ALTER TABLE rack_inspection_rounds MODIFY status ENUM('pending','in_progress','completed') NOT NULL DEFAULT 'pending'")
  }
}
