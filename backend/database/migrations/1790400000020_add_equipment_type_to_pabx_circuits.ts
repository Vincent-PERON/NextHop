import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  protected tableName = 'pabx_circuits'

  async up() {
    // Type d'équipement terminal du circuit : détermine l'icône affichée et le regroupement de la liste
    // (téléphone analogique / téléphone numérique / borne DECT-IBS).
    this.schema.alterTable(this.tableName, (t) => {
      t.enum('equipment_type', ['analog_phone', 'digital_phone', 'ibs_beacon']).notNullable().defaultTo('analog_phone')
    })
  }

  async down() {
    this.schema.alterTable(this.tableName, (t) => {
      t.dropColumn('equipment_type')
    })
  }
}
