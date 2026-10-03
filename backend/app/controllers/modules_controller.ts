import type { HttpContext } from '@adonisjs/core/http'
import ModuleSetting from '#models/module_setting'
import { moduleSettingsValidator } from '#validators/modules'
import { audit, diffOf } from '#services/audit'
import { modulesLicensed } from '#services/modules'
import { hasFeature } from '#services/license'
import { unprocessable } from '#exceptions/unprocessable'

export default class ModulesController {
  /** Accessible à tout utilisateur authentifié : la navigation en a besoin pour masquer un module (ou la connexion LDAP/SSO) sans licence. */
  async show() {
    const row = await ModuleSetting.find(1)
    const flags = row ? row.serialize() : { pabx_circuit_enabled: false, fiber_circuit_enabled: false, phpipam_import_enabled: false }
    return { ...flags, licensed: await modulesLicensed(), ldap_sso_licensed: await hasFeature('ldap_sso') }
  }

  /** Réservé aux super-utilisateurs (groupe de routes). Désactiver reste toujours permis ; activer exige une licence couvrant les modules. */
  async update(ctx: HttpContext) {
    const payload = await ctx.request.validateUsing(moduleSettingsValidator)
    if ((payload.pabxCircuitEnabled || payload.fiberCircuitEnabled || payload.phpipamImportEnabled) && !(await modulesLicensed())) {
      return unprocessable('Licence requise pour activer un module.')
    }
    const existing = await ModuleSetting.find(1)
    const before = existing?.serialize() ?? { pabx_circuit_enabled: false, fiber_circuit_enabled: false, phpipam_import_enabled: false }
    const row = existing ?? new ModuleSetting()
    row.merge(payload)
    row.id = 1
    await row.save()
    await audit(ctx, existing ? 'update' : 'create', 'module_settings', 1, { label: 'modules', diff: diffOf(before, row.serialize()) })
    return { ...row.serialize(), licensed: await modulesLicensed() }
  }
}
