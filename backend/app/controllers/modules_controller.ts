import type { HttpContext } from '@adonisjs/core/http'
import ModuleSetting from '#models/module_setting'
import { moduleSettingsValidator } from '#validators/modules'
import { audit, diffOf } from '#services/audit'

const DEFAULT_FLAGS = { pabx_circuit_enabled: false, fiber_circuit_enabled: false, phpipam_import_enabled: false, rack_inspection_enabled: false, exploitation_enabled: false }

export default class ModulesController {
  /** Accessible à tout utilisateur authentifié : la navigation en a besoin pour masquer les modules désactivés. */
  async show() {
    const row = await ModuleSetting.find(1)
    return row ? row.serialize() : DEFAULT_FLAGS
  }

  /** Réservé aux super-utilisateurs (groupe de routes). */
  async update(ctx: HttpContext) {
    const payload = await ctx.request.validateUsing(moduleSettingsValidator)
    const existing = await ModuleSetting.find(1)
    const before = existing?.serialize() ?? DEFAULT_FLAGS
    const row = existing ?? new ModuleSetting()
    row.merge(payload)
    row.id = 1
    await row.save()
    await audit(ctx, existing ? 'update' : 'create', 'module_settings', 1, { label: 'modules', diff: diffOf(before, row.serialize()) })
    return row.serialize()
  }
}
