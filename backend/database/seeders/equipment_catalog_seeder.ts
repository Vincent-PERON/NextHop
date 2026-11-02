import { BaseSeeder } from '@adonisjs/lucid/seeders'
import { syncEquipmentCatalog, syncManufacturers } from '#services/equipment_catalog'

/** Types, rôles et fabricants livrés : upsert sur le slug, jamais d'écrasement ni de doublon (relançable à volonté). */
export default class extends BaseSeeder {
  async run() {
    await syncEquipmentCatalog(this.client)
    await syncManufacturers(this.client)
  }
}
