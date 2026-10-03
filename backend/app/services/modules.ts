import ModuleSetting from '#models/module_setting'
import { hasFeature } from '#services/license'

export const MODULE_KEYS = ['pabx_circuit', 'fiber_circuit', 'phpipam_import'] as const
export type ModuleKey = (typeof MODULE_KEYS)[number]

/** Réglages bruts enregistrés par l'administrateur (sans tenir compte de la licence) : désactivé par défaut tant qu'aucune ligne n'existe en base. */
export async function moduleFlags(): Promise<Record<ModuleKey, boolean>> {
  const row = await ModuleSetting.find(1)
  return {
    pabx_circuit: row?.pabxCircuitEnabled ?? false,
    fiber_circuit: row?.fiberCircuitEnabled ?? false,
    phpipam_import: row?.phpipamImportEnabled ?? false,
  }
}

/** Licence couvrant le bloc générique « modules » (PABX, Fibre, et Import phpIPAM par défaut). */
export async function modulesLicensed(): Promise<boolean> {
  return hasFeature('modules')
}

/** L'import phpIPAM peut aussi être licencié seul (vente à l'acte), sans débloquer PABX/Fibre. */
export async function phpipamImportLicensed(): Promise<boolean> {
  if (await modulesLicensed()) return true
  return hasFeature('phpipam_import')
}

function licensedFor(key: ModuleKey): Promise<boolean> {
  return key === 'phpipam_import' ? phpipamImportLicensed() : modulesLicensed()
}

/** État effectif (réglage ET licence) : c'est celui-ci qui doit conditionner tout accès réel. */
export async function isModuleEnabled(key: ModuleKey): Promise<boolean> {
  if (!(await licensedFor(key))) return false
  return (await moduleFlags())[key]
}
