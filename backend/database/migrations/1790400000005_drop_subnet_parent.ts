import { BaseSchema } from '@adonisjs/lucid/schema'

// Les sous-réseaux ne peuvent plus se chevaucher : la hiérarchie parent/enfant n'a plus lieu d'être.
export default class extends BaseSchema {
  async up() {
    this.schema.alterTable('subnets', (t) => {
      t.dropForeign(['parent_id'])
    })
    this.schema.alterTable('subnets', (t) => {
      t.dropColumn('parent_id')
    })
  }

  async down() {
    this.schema.alterTable('subnets', (t) => {
      t.integer('parent_id').unsigned().nullable().references('id').inTable('subnets').onDelete('RESTRICT')
    })
  }
}
