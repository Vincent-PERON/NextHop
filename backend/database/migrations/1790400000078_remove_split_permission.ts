import { BaseSchema } from '@adonisjs/lucid/schema'

/** La fonction « Découper un sous-réseau » est supprimée : on retire le droit correspondant des autorisations existantes. */
export default class extends BaseSchema {
  async up() {
    await this.defer(async (db) => {
      const rows = await db.from('object_permissions').select('id', 'actions')
      for (const r of rows) {
        const actions: string[] = typeof r.actions === 'string' ? JSON.parse(r.actions) : r.actions
        if (!Array.isArray(actions) || !actions.includes('split')) continue
        await db.from('object_permissions').where('id', r.id).update({ actions: JSON.stringify(actions.filter((a) => a !== 'split')) })
      }
    })
  }

  async down() {}
}
