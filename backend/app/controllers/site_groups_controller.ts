import ResourceController from '#controllers/resource_controller'
import SiteGroup from '#models/site_group'
import Site from '#models/site'
import { siteGroupValidator } from '#validators/site'
import { unprocessable } from '#exceptions/unprocessable'

export default class SiteGroupsController extends ResourceController {
  protected model = SiteGroup
  protected entity = 'site_group'
  protected validator = siteGroupValidator
  protected filters = { parent_id: 'parent_id' }

  protected async prepare(payload: Record<string, any>, existing?: SiteGroup) {
    if (payload.parentId) {
      if (existing && payload.parentId === existing.id) return unprocessable('Un groupe ne peut pas être son propre parent.')
      // détection de cycle : on remonte la chaîne des parents
      let cursor = await SiteGroup.find(payload.parentId)
      if (!cursor) return unprocessable('Groupe parent introuvable.')
      let guard = 0
      while (cursor && guard++ < 100) {
        if (existing && cursor.id === existing.id) return unprocessable('Cycle détecté dans la hiérarchie des groupes.')
        cursor = cursor.parentId ? await SiteGroup.find(cursor.parentId) : null
      }
    }
    return payload
  }

  protected async beforeDelete(row: SiteGroup) {
    const children = await SiteGroup.query().where('parent_id', row.id).first()
    if (children) this.conflict('Ce groupe contient des sous-groupes.')
    const site = await Site.query().where('site_group_id', row.id).first()
    if (site) this.conflict('Ce groupe contient encore des sites.')
  }
}
