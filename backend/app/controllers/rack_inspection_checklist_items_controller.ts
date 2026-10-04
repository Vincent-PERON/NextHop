import db from '@adonisjs/lucid/services/db'
import ResourceController from '#controllers/resource_controller'
import RackInspectionChecklistItem from '#models/rack_inspection_checklist_item'
import { checklistItemCreateValidator, checklistItemUpdateValidator } from '#validators/rack_inspection'
import { conflict } from '#exceptions/unprocessable'

export default class RackInspectionChecklistItemsController extends ResourceController {
  protected model = RackInspectionChecklistItem
  protected entity = 'rack_inspection_checklist_item'
  protected validator = checklistItemCreateValidator
  protected updateValidator = checklistItemUpdateValidator
  protected hasSlug = false
  protected searchColumns = ['label', 'description']
  protected defaultSort = 'position'

  /** Un item déjà utilisé dans l'historique d'une ronde ne doit jamais être supprimé (réécrirait un compte-rendu passé) : désactivez-le plutôt. */
  protected async beforeDelete(row: RackInspectionChecklistItem) {
    const path = `$."${row.id}"`
    const res = await db.rawQuery(
      "SELECT 1 AS used FROM rack_inspection_rack_entries WHERE checklist_values IS NOT NULL AND JSON_CONTAINS_PATH(checklist_values, 'one', ?) LIMIT 1",
      [path]
    )
    const rows = Array.isArray(res[0]) ? res[0] : res
    if (rows.length) return conflict('Cet item a déjà été utilisé dans une ronde : désactivez-le plutôt que de le supprimer.')
  }
}
